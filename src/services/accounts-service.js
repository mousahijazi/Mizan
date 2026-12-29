import {
  getObjectStore,
  requestToPromise,
  runReadTransaction,
  runWriteTransaction,
} from "../db/database.js";
import { STORE_NAMES } from "../db/schema.js";
import {
  getCurrency,
  isSupportedCurrency,
} from "../utils/currency.js";

export const ACCOUNT_TYPES = Object.freeze({
  cash: "cash",
  bank: "bank",
});

export const ACCOUNT_CURRENCY = "ILS";

export class AccountsServiceError extends Error {
  constructor(code, message, fieldErrors = {}) {
    super(message);
    this.name = "AccountsServiceError";
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

function validateAccountId(id) {
  if (typeof id !== "string" || id.trim().length === 0) {
    throw new AccountsServiceError(
      "INVALID_ACCOUNT_ID",
      "A valid account ID is required.",
    );
  }
}

export function validateAccountInput(input) {
  const fieldErrors = {};
  const name = typeof input?.name === "string" ? input.name.trim() : "";
  const type = input?.type;
  const currencyCode =
    input?.currencyCode ??
    input?.currency ??
    ACCOUNT_CURRENCY;
  const openingBalanceMinor = input?.openingBalanceMinor;

  if (!name) {
    fieldErrors.name = "An account name is required.";
  } else if (name.length > 80) {
    fieldErrors.name = "Account names must be 80 characters or fewer.";
  }

  if (!Object.values(ACCOUNT_TYPES).includes(type)) {
    fieldErrors.type = "Choose a supported account type.";
  }

  if (!isSupportedCurrency(currencyCode)) {
    fieldErrors.currency = "Choose a supported account currency.";
    fieldErrors.currencyCode = "Choose a supported account currency.";
  }

  if (!Number.isSafeInteger(openingBalanceMinor)) {
    fieldErrors.openingBalanceMinor =
      "The opening balance must be a safe integer number of agorot.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new AccountsServiceError(
      "INVALID_ACCOUNT",
      "The account details are invalid.",
      fieldErrors,
    );
  }

  return {
    name,
    type,
    currency: currencyCode,
    currencyCode,
    currencyMinorUnitDigits: getCurrency(currencyCode).minorUnitDigits,
    openingBalanceMinor,
  };
}

function getAccountOrReject(transaction, id, operation) {
  const accountStore = getObjectStore(transaction, STORE_NAMES.accounts);
  const getRequest = accountStore.get(id);

  return new Promise((resolve, reject) => {
    getRequest.addEventListener(
      "error",
      () => reject(getRequest.error),
      { once: true },
    );

    getRequest.addEventListener(
      "success",
      () => {
        const account = getRequest.result;
        if (!account) {
          reject(
            new AccountsServiceError(
              "ACCOUNT_NOT_FOUND",
              "The requested account does not exist.",
            ),
          );
          return;
        }

        try {
          Promise.resolve(operation(account, accountStore)).then(
            resolve,
            reject,
          );
        } catch (error) {
          reject(error);
        }
      },
      { once: true },
    );
  });
}

function saveAccount(accountStore, account) {
  const putRequest = accountStore.put(account);
  return requestToPromise(putRequest).then(() => account);
}

function countAccountTransactions(transaction, id) {
  const transactionStore = getObjectStore(
    transaction,
    STORE_NAMES.transactions,
  );
  const sourceCount = transactionStore.index("by-account-id").count(id);
  const destinationCount = transactionStore
    .index("by-destination-account-id")
    .count(id);

  return Promise.all([
    requestToPromise(sourceCount),
    requestToPromise(destinationCount),
  ]).then(([sourceReferences, destinationReferences]) =>
    sourceReferences + destinationReferences,
  );
}

function setArchived(id, isArchived) {
  validateAccountId(id);

  return runWriteTransaction(STORE_NAMES.accounts, (transaction) =>
    getAccountOrReject(transaction, id, (account, accountStore) =>
      saveAccount(accountStore, {
        ...account,
        isArchived,
        updatedAt: new Date().toISOString(),
      }),
    ),
  );
}

export async function listAccounts() {
  const accounts = await runReadTransaction(
    STORE_NAMES.accounts,
    (transaction) =>
      requestToPromise(
        getObjectStore(transaction, STORE_NAMES.accounts).getAll(),
      ),
  );

  return accounts.sort((first, second) => {
    if (first.isArchived !== second.isArchived) {
      return Number(first.isArchived) - Number(second.isArchived);
    }

    return first.name.localeCompare(second.name, "ar");
  });
}

export async function getAccount(id) {
  validateAccountId(id);

  const account = await runReadTransaction(
    STORE_NAMES.accounts,
    (transaction) =>
      requestToPromise(
        getObjectStore(transaction, STORE_NAMES.accounts).get(id),
      ),
  );

  if (!account) {
    throw new AccountsServiceError(
      "ACCOUNT_NOT_FOUND",
      "The requested account does not exist.",
    );
  }

  return account;
}

export async function createAccount(input) {
  const details = validateAccountInput(input);
  const id = globalThis.crypto?.randomUUID?.();
  if (!id) {
    throw new Error("A secure UUID generator is unavailable in this browser.");
  }

  const timestamp = new Date().toISOString();
  const account = {
    id,
    ...details,
    createdAt: timestamp,
    updatedAt: timestamp,
    isArchived: false,
  };

  try {
    await runWriteTransaction(STORE_NAMES.accounts, (transaction) =>
      requestToPromise(
        getObjectStore(transaction, STORE_NAMES.accounts).add(account),
      ),
    );
  } catch (error) {
    if (error.name === "ConstraintError") {
      throw new AccountsServiceError(
        "DUPLICATE_ACCOUNT_ID",
        "An account with this ID already exists.",
      );
    }
    throw error;
  }

  return account;
}

export async function updateAccount(id, input) {
  validateAccountId(id);
  const details = validateAccountInput(input);

  return runWriteTransaction(
    [STORE_NAMES.accounts, STORE_NAMES.transactions],
    (transaction) =>
      getAccountOrReject(transaction, id, (account, accountStore) => {
        const saveUpdatedAccount = () =>
          saveAccount(accountStore, {
            ...account,
            ...details,
            updatedAt: new Date().toISOString(),
          });

        const openingBalanceChanged =
          details.openingBalanceMinor !== account.openingBalanceMinor;
        const currentCurrency =
          account.currencyCode ?? account.currency ?? ACCOUNT_CURRENCY;
        const currencyChanged =
          details.currencyCode !== currentCurrency;

        if (!openingBalanceChanged && !currencyChanged) {
          return saveUpdatedAccount();
        }

        return countAccountTransactions(transaction, id).then(
          (referenceCount) => {
            if (referenceCount > 0) {
              if (currencyChanged) {
                throw new AccountsServiceError(
                  "ACCOUNT_CURRENCY_HAS_TRANSACTIONS",
                  "An account currency cannot change after transactions are linked.",
                );
              }
              throw new AccountsServiceError(
                "ACCOUNT_HAS_TRANSACTIONS",
                "An account opening balance cannot change after transactions are linked.",
              );
            }

            return saveUpdatedAccount();
          },
        );
      }),
  );
}

export function archiveAccount(id) {
  return setArchived(id, true);
}

export function restoreAccount(id) {
  return setArchived(id, false);
}

export async function deleteAccount(id) {
  validateAccountId(id);

  return runWriteTransaction(
    [STORE_NAMES.accounts, STORE_NAMES.transactions],
    (transaction) =>
      getAccountOrReject(transaction, id, (account, accountStore) => {
        return countAccountTransactions(transaction, id).then(
          (referenceCount) => {
            if (referenceCount > 0) {
              throw new AccountsServiceError(
                "ACCOUNT_HAS_TRANSACTIONS",
                "Accounts with linked transactions cannot be deleted.",
              );
            }

            return requestToPromise(accountStore.delete(account.id)).then(
              () => account.id,
            );
          },
        );
      }),
  );
}
