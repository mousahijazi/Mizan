import {
  getObjectStore,
  requestToPromise,
  runReadTransaction,
  runWriteTransaction,
} from "../db/database.js";
import { STORE_NAMES } from "../db/schema.js";
import { calculateAccountBalances } from "../utils/account-balances.js";
import {
  convertMinorUnits,
  getCurrency,
  isSupportedCurrency,
} from "../utils/currency.js";
import { PAYMENT_METHOD_TYPES } from "./external-parties-service.js";

export const TRANSACTION_TYPES = Object.freeze({
  income: "income",
  expense: "expense",
  transfer: "transfer",
});

export class TransactionsServiceError extends Error {
  constructor(code, message, fieldErrors = {}) {
    super(message);
    this.name = "TransactionsServiceError";
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

function validateResultingBalances(transaction, nextRecord, excludedId = null) {
  const accountsRequest = getObjectStore(
    transaction,
    STORE_NAMES.accounts,
  ).getAll();
  const transactionsRequest = getObjectStore(
    transaction,
    STORE_NAMES.transactions,
  ).getAll();

  return Promise.all([
    requestToPromise(accountsRequest),
    requestToPromise(transactionsRequest),
  ]).then(([accounts, transactions]) => {
    const updatedLedger = transactions.filter(
      (record) => record.id !== excludedId,
    );
    if (nextRecord) {
      updatedLedger.push(nextRecord);
    }

    try {
      calculateAccountBalances(accounts, updatedLedger);
    } catch (error) {
      if (error instanceof RangeError) {
        throw new TransactionsServiceError(
          "BALANCE_OUT_OF_RANGE",
          "The operation would exceed the supported account balance range.",
          { amountMinor: "The resulting account balance is outside the supported range." },
        );
      }
      throw error;
    }
  });
}

function createId() {
  const id = globalThis.crypto?.randomUUID?.();
  if (!id) {
    throw new Error("A secure UUID generator is unavailable in this browser.");
  }
  return id;
}

function isValidDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function normalizeOptionalId(value) {
  if (value === undefined || value === null || value === "") {
    return null;
  }
  return typeof value === "string" ? value.trim() || null : value;
}

export function validateTransactionInput(input) {
  const type = input?.type;
  const amountMinor = input?.amountMinor;
  const transactionAmountMinor =
    input?.transactionAmountMinor ?? amountMinor;
  const transactionCurrency =
    input?.transactionCurrency ?? "ILS";
  const accountId =
    typeof input?.accountId === "string" ? input.accountId.trim() : "";
  const destinationAccountId =
    typeof input?.destinationAccountId === "string"
      ? input.destinationAccountId.trim()
      : "";
  const date = input?.date;
  const description =
    typeof input?.description === "string" ? input.description.trim() : "";
  const externalPartyId = normalizeOptionalId(input?.externalPartyId);
  const externalPaymentMethodId = normalizeOptionalId(
    input?.externalPaymentMethodId,
  );
  const fieldErrors = {};

  if (!Object.values(TRANSACTION_TYPES).includes(type)) {
    fieldErrors.type = "Choose a supported operation type.";
  }

  if (
    !Number.isSafeInteger(transactionAmountMinor) ||
    transactionAmountMinor <= 0
  ) {
    fieldErrors.amountMinor =
      "The amount must be a positive safe integer number of agorot.";
  }
  if (!isSupportedCurrency(transactionCurrency)) {
    fieldErrors.transactionCurrency =
      "Choose a supported transaction currency.";
  }

  if (!accountId) {
    fieldErrors.accountId = "Choose a personal account.";
  }

  if (!isValidDate(date)) {
    fieldErrors.date = "Enter a valid calendar date.";
  }

  if (description.length > 500) {
    fieldErrors.description = "Notes must be 500 characters or fewer.";
  }

  if (type === TRANSACTION_TYPES.transfer) {
    if (!destinationAccountId) {
      fieldErrors.destinationAccountId = "Choose a destination account.";
    } else if (destinationAccountId === accountId) {
      fieldErrors.destinationAccountId =
        "The source and destination accounts must be different.";
    }

    if (externalPartyId || externalPaymentMethodId) {
      fieldErrors.externalPartyId =
        "An internal transfer cannot be associated with an external party.";
    }
  } else if (type === TRANSACTION_TYPES.income || type === TRANSACTION_TYPES.expense) {
    if (externalPartyId !== null && typeof externalPartyId !== "string") {
      fieldErrors.externalPartyId = "Choose a valid external party.";
    }
    if (
      externalPaymentMethodId !== null &&
      typeof externalPaymentMethodId !== "string"
    ) {
      fieldErrors.externalPaymentMethodId = "Choose a valid payment method.";
    }
    if (externalPaymentMethodId !== null && !externalPartyId) {
      fieldErrors.externalPaymentMethodId =
        "A payment method requires an associated external party.";
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new TransactionsServiceError(
      "INVALID_TRANSACTION",
      "The financial operation details are invalid.",
      fieldErrors,
    );
  }

  return {
    type,
    amountMinor,
    transactionAmountMinor,
    transactionCurrency,
    transactionAmountMinorDigits:
      isSupportedCurrency(transactionCurrency)
        ? getCurrency(transactionCurrency).minorUnitDigits
        : null,
    exchangeRate: input?.exchangeRate ?? null,
    accountId,
    ...(type === TRANSACTION_TYPES.transfer ? { destinationAccountId } : {}),
    date,
    description,
    externalPartyId:
      type === TRANSACTION_TYPES.transfer ? null : externalPartyId,
    externalPaymentMethodId:
      type === TRANSACTION_TYPES.transfer ? null : externalPaymentMethodId,
  };
}

function maskIdentifier(identifier) {
  if (!identifier) {
    return "";
  }
  const visibleCharacters = Array.from(identifier).slice(-4).join("");
  return `•••• ${visibleCharacters}`;
}

function loadReferences(transaction, details, existing = null) {
  const accountStore = getObjectStore(transaction, STORE_NAMES.accounts);
  const partyStore = getObjectStore(transaction, STORE_NAMES.externalParties);
  const methodStore = getObjectStore(
    transaction,
    STORE_NAMES.externalPaymentMethods,
  );
  const requests = [
    accountStore.get(details.accountId),
    details.type === TRANSACTION_TYPES.transfer
      ? accountStore.get(details.destinationAccountId)
      : null,
    details.externalPartyId ? partyStore.get(details.externalPartyId) : null,
    details.externalPaymentMethodId
      ? methodStore.get(details.externalPaymentMethodId)
      : null,
  ];

  return Promise.all(
    requests.map((request) =>
      request ? requestToPromise(request) : Promise.resolve(null),
    ),
  ).then(([sourceAccount, destinationAccount, party, method]) => {
    if (!sourceAccount) {
      throw new TransactionsServiceError(
        "ACCOUNT_NOT_FOUND",
        "The selected personal account does not exist.",
        { accountId: "Choose an existing personal account." },
      );
    }

    const sourceCurrency =
      sourceAccount.currencyCode ??
      sourceAccount.currency ??
      "ILS";
    const sourceCurrencyDetails = getCurrency(sourceCurrency);

    if (details.type === TRANSACTION_TYPES.transfer) {
      if (!destinationAccount) {
        throw new TransactionsServiceError(
          "ACCOUNT_NOT_FOUND",
          "The destination personal account does not exist.",
          { destinationAccountId: "Choose an existing destination account." },
        );
      }
      const destinationCurrency =
        destinationAccount.currencyCode ??
        destinationAccount.currency ??
        "ILS";
      if (sourceCurrency !== destinationCurrency) {
        throw new TransactionsServiceError(
          "CROSS_CURRENCY_TRANSFER_NOT_IMPLEMENTED",
          "Cross-currency transfers are not implemented in this stage.",
        );
      }

      details.accountCurrencyAtTransaction = sourceCurrency;
      details.accountAmountMinorDigits = sourceCurrencyDetails.minorUnitDigits;
      details.accountAmountMinor = details.transactionAmountMinor;
      details.amountMinor = details.transactionAmountMinor;
      details.sourceAmountMinor = details.transactionAmountMinor;
      details.destinationAmountMinor = details.transactionAmountMinor;
      details.sourceCurrencyAtTransaction = sourceCurrency;
      details.destinationCurrencyAtTransaction = destinationCurrency;
      details.exchangeRate = {
        baseCurrency: sourceCurrency,
        quoteCurrency: destinationCurrency,
        numerator: 1,
        denominator: 1,
        provider: "mizan-intrinsic",
        retrievedAt: null,
        effectiveDate: null,
        sourceClass: "intrinsic",
        originalPrecision: sourceCurrencyDetails.minorUnitDigits,
        roundingMode: "none",
      };
    } else {
      const accountCurrencyDetails = getCurrency(sourceCurrency);
      let exchangeRate;
      let converted;

      if (details.transactionCurrency === sourceCurrency) {
        converted = convertMinorUnits({
          sourceAmountMinor: details.transactionAmountMinor,
          sourceCurrency: details.transactionCurrency,
          destinationCurrency: sourceCurrency,
          exchangeRate: { numerator: 1, denominator: 1 },
        });
        exchangeRate = {
          baseCurrency: details.transactionCurrency,
          quoteCurrency: sourceCurrency,
          numerator: 1,
          denominator: 1,
          provider: "mizan-intrinsic",
          retrievedAt: null,
          effectiveDate: null,
          sourceClass: "intrinsic",
          originalPrecision:
            getCurrency(details.transactionCurrency).minorUnitDigits,
          roundingMode: "none",
        };
      } else {
        if (!details.exchangeRate) {
          throw new TransactionsServiceError(
            "EXCHANGE_RATE_REQUIRED",
            "An exact exchange-rate snapshot is required for a cross-currency operation.",
          );
        }
        const rate = details.exchangeRate;
        if (
          rate.baseCurrency !== details.transactionCurrency ||
          rate.quoteCurrency !== sourceCurrency
        ) {
          throw new TransactionsServiceError(
            "INVALID_EXCHANGE_RATE",
            "The exchange rate does not match the transaction currencies.",
          );
        }
        converted = convertMinorUnits({
          sourceAmountMinor: details.transactionAmountMinor,
          sourceCurrency: details.transactionCurrency,
          destinationCurrency: sourceCurrency,
          exchangeRate: rate,
        });
        exchangeRate = {
          ...rate,
          numerator: Number(converted.numerator),
          denominator: Number(converted.denominator),
          sourceClass: rate.sourceClass || "manual",
          roundingMode: "half-expand",
        };
      }

      details.accountCurrencyAtTransaction = sourceCurrency;
      details.accountAmountMinorDigits =
        accountCurrencyDetails.minorUnitDigits;
      details.accountAmountMinor = converted.amountMinor;
      details.amountMinor = converted.amountMinor;
      details.exchangeRate = exchangeRate;
    }

    const sameSource = existing?.accountId === details.accountId;
    if (sourceAccount.isArchived && !sameSource) {
      throw new TransactionsServiceError(
        "ACCOUNT_ARCHIVED",
        "New operations require an active personal account.",
        { accountId: "Choose an active personal account." },
      );
    }

    if (details.type === TRANSACTION_TYPES.transfer) {
      if (!destinationAccount) {
        throw new TransactionsServiceError(
          "ACCOUNT_NOT_FOUND",
          "The destination personal account does not exist.",
          { destinationAccountId: "Choose an existing destination account." },
        );
      }

      const sameDestination =
        existing?.destinationAccountId === details.destinationAccountId;
      if (destinationAccount.isArchived && !sameDestination) {
        throw new TransactionsServiceError(
          "ACCOUNT_ARCHIVED",
          "Transfers require active source and destination accounts.",
          { destinationAccountId: "Choose an active destination account." },
        );
      }
    }

    if (details.externalPartyId && !party) {
      throw new TransactionsServiceError(
        "PARTY_NOT_FOUND",
        "The selected external party does not exist.",
        { externalPartyId: "Choose an existing external party." },
      );
    }

    if (party?.isArchived && existing?.externalPartyId !== party.id) {
      throw new TransactionsServiceError(
        "PARTY_ARCHIVED",
        "New operations require an active external party.",
        { externalPartyId: "Choose an active external party." },
      );
    }

    if (details.externalPaymentMethodId && !method) {
      throw new TransactionsServiceError(
        "PAYMENT_METHOD_NOT_FOUND",
        "The selected payment method does not exist.",
        { externalPaymentMethodId: "Choose an existing payment method." },
      );
    }

    if (method) {
      if (method.partyId !== details.externalPartyId) {
        throw new TransactionsServiceError(
          "PAYMENT_METHOD_PARTY_MISMATCH",
          "The payment method does not belong to the selected external party.",
          { externalPaymentMethodId: "Choose a method belonging to this party." },
        );
      }
      if (
        method.isArchived &&
        existing?.externalPaymentMethodId !== method.id
      ) {
        throw new TransactionsServiceError(
          "PAYMENT_METHOD_ARCHIVED",
          "New operations require an active external payment method.",
          {
            externalPaymentMethodId:
              "Choose an active payment method for this party.",
          },
        );
      }
    }

    return { sourceAccount, destinationAccount, party, method };
  });
}

function buildTransaction(details, references, existing = null) {
  const timestamp = new Date().toISOString();
  const keepPartySnapshot =
    existing?.externalPartyId === details.externalPartyId;
  const keepMethodSnapshot =
    existing?.externalPaymentMethodId === details.externalPaymentMethodId;
  const externalPaymentMethodSnapshot = details.externalPaymentMethodId
    ? keepMethodSnapshot && existing.externalPaymentMethodSnapshot
      ? existing.externalPaymentMethodSnapshot
      : {
          id: references.method.id,
          label: references.method.label,
          type: references.method.type,
          maskedIdentifier: maskIdentifier(references.method.identifier),
        }
    : null;

  const record = {
    ...(existing || {}),
    id: existing?.id || createId(),
    ...details,
    externalPartyNameSnapshot: details.externalPartyId
      ? keepPartySnapshot && existing.externalPartyNameSnapshot
        ? existing.externalPartyNameSnapshot
        : references.party.name
      : null,
    externalPaymentMethodSnapshot,
    categoryId: existing?.categoryId ?? null,
    createdAt: existing?.createdAt || timestamp,
    updatedAt: timestamp,
  };

  if (details.type !== TRANSACTION_TYPES.transfer) {
    delete record.destinationAccountId;
  }
  return record;
}

export async function createTransaction(input) {
  const details = validateTransactionInput(input);

  return runWriteTransaction(
    [
      STORE_NAMES.accounts,
      STORE_NAMES.externalParties,
      STORE_NAMES.externalPaymentMethods,
      STORE_NAMES.transactions,
    ],
    (transaction) =>
      loadReferences(transaction, details).then((references) => {
        const record = buildTransaction(details, references);
        const transactionStore = getObjectStore(
          transaction,
          STORE_NAMES.transactions,
        );
        return validateResultingBalances(transaction, record).then(() =>
          requestToPromise(transactionStore.add(record)).then(() => record),
        );
      }),
  );
}

export async function getTransaction(transactionId) {
  if (typeof transactionId !== "string" || !transactionId.trim()) {
    throw new TransactionsServiceError(
      "INVALID_TRANSACTION_ID",
      "A transaction ID is required.",
    );
  }

  const record = await runReadTransaction(STORE_NAMES.transactions, (transaction) =>
    requestToPromise(
      getObjectStore(transaction, STORE_NAMES.transactions).get(transactionId),
    ),
  );

  if (!record) {
    throw new TransactionsServiceError(
      "TRANSACTION_NOT_FOUND",
      "The requested financial operation does not exist.",
    );
  }
  return record;
}

export async function updateTransaction(transactionId, input) {
  if (typeof transactionId !== "string" || !transactionId.trim()) {
    throw new TransactionsServiceError(
      "INVALID_TRANSACTION_ID",
      "A transaction ID is required.",
    );
  }
  const details = validateTransactionInput(input);

  return runWriteTransaction(
    [
      STORE_NAMES.accounts,
      STORE_NAMES.externalParties,
      STORE_NAMES.externalPaymentMethods,
      STORE_NAMES.transactions,
    ],
    (transaction) => {
      const transactionStore = getObjectStore(
        transaction,
        STORE_NAMES.transactions,
      );
      return requestToPromise(transactionStore.get(transactionId)).then(
        (existing) => {
          if (!existing) {
            throw new TransactionsServiceError(
              "TRANSACTION_NOT_FOUND",
              "The requested financial operation does not exist.",
            );
          }

          return loadReferences(transaction, details, existing).then(
            (references) => {
              const record = buildTransaction(details, references, existing);
              return validateResultingBalances(
                transaction,
                record,
                existing.id,
              ).then(() =>
                requestToPromise(transactionStore.put(record)).then(
                  () => record,
                ),
              );
            },
          );
        },
      );
    },
  );
}

export async function deleteTransaction(transactionId) {
  if (typeof transactionId !== "string" || !transactionId.trim()) {
    throw new TransactionsServiceError(
      "INVALID_TRANSACTION_ID",
      "A transaction ID is required.",
    );
  }

  return runWriteTransaction(
    [STORE_NAMES.accounts, STORE_NAMES.transactions],
    (transaction) => {
      const store = getObjectStore(transaction, STORE_NAMES.transactions);
      return requestToPromise(store.get(transactionId)).then((record) => {
        if (!record) {
          throw new TransactionsServiceError(
            "TRANSACTION_NOT_FOUND",
            "The requested financial operation does not exist.",
          );
        }
        return validateResultingBalances(transaction, null, transactionId).then(
          () =>
            requestToPromise(store.delete(transactionId)).then(
              () => transactionId,
            ),
        );
      });
    },
  );
}

function enrichTransaction(record, accountsById) {
  return {
    ...record,
    accountName: accountsById.get(record.accountId)?.name || "حساب غير متاح",
    destinationAccountName: record.destinationAccountId
      ? accountsById.get(record.destinationAccountId)?.name || "حساب غير متاح"
      : null,
    externalPartyName:
      record.externalPartyNameSnapshot || record.externalPartyId || null,
    externalPaymentMethodLabel:
      record.externalPaymentMethodSnapshot?.label || null,
  };
}

export async function listTransactions() {
  const [records, accounts] = await runReadTransaction(
    [STORE_NAMES.transactions, STORE_NAMES.accounts],
    (transaction) =>
      Promise.all([
        requestToPromise(
          getObjectStore(transaction, STORE_NAMES.transactions).getAll(),
        ),
        requestToPromise(
          getObjectStore(transaction, STORE_NAMES.accounts).getAll(),
        ),
      ]),
  );
  const accountsById = new Map(accounts.map((account) => [account.id, account]));

  return records
    .map((record) => enrichTransaction(record, accountsById))
    .sort((first, second) => {
      const dateOrder = second.date.localeCompare(first.date);
      return dateOrder || second.createdAt.localeCompare(first.createdAt);
    });
}

export async function getPartyFinancialHistory(partyId) {
  if (typeof partyId !== "string" || !partyId.trim()) {
    throw new TransactionsServiceError(
      "INVALID_PARTY_ID",
      "A party ID is required.",
    );
  }

  const [records, accounts] = await runReadTransaction(
    [STORE_NAMES.transactions, STORE_NAMES.accounts],
    (transaction) =>
      Promise.all([
        requestToPromise(
          getObjectStore(transaction, STORE_NAMES.transactions)
            .index("by-external-party-id")
            .getAll(partyId),
        ),
        requestToPromise(
          getObjectStore(transaction, STORE_NAMES.accounts).getAll(),
        ),
      ]),
  );
  const accountsById = new Map(accounts.map((account) => [account.id, account]));
  const history = records
    .map((record) => enrichTransaction(record, accountsById))
    .sort((first, second) => {
      const dateOrder = second.date.localeCompare(first.date);
      return dateOrder || second.createdAt.localeCompare(first.createdAt);
    });
  let paidMinor = 0n;
  let receivedMinor = 0n;

  for (const record of history) {
    if (record.type === TRANSACTION_TYPES.expense) {
      paidMinor += BigInt(record.amountMinor);
    } else if (record.type === TRANSACTION_TYPES.income) {
      receivedMinor += BigInt(record.amountMinor);
    } else {
      throw new TypeError(
        "An external party history contains a non-income or expense record.",
      );
    }

  }

  return {
    transactions: history,
    paidMinor,
    receivedMinor,
    transactionCount: history.length,
    firstTransactionDate: history.length
      ? history.reduce(
          (first, record) =>
            record.date < first ? record.date : first,
          history[0].date,
        )
      : null,
    latestTransactionDate: history.length ? history[0].date : null,
  };
}

export function getPaymentMethodTypeLabel(type) {
  const labels = {
    [PAYMENT_METHOD_TYPES.bankAccount]: "حساب بنكي",
    [PAYMENT_METHOD_TYPES.mobileWallet]: "محفظة هاتف",
    [PAYMENT_METHOD_TYPES.other]: "أخرى",
  };
  return labels[type] || "طريقة دفع";
}
