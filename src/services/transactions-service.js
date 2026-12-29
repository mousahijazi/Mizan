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

function isValidTimestamp(value) {
  return (
    typeof value === "string" &&
    isValidDate(value.slice(0, 10)) &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(
      value,
    ) &&
    Number.isFinite(Date.parse(value))
  );
}

function validateCrossCurrencySnapshot(rate, baseCurrency, quoteCurrency) {
  if (
    !rate ||
    typeof rate !== "object" ||
    Array.isArray(rate) ||
    rate.baseCurrency !== baseCurrency ||
    rate.quoteCurrency !== quoteCurrency ||
    !["manual", "live", "cached"].includes(rate.sourceClass) ||
    typeof rate.provider !== "string" ||
    !rate.provider.trim() ||
    !isValidDate(rate.effectiveDate) ||
    !isValidTimestamp(rate.retrievedAt) ||
    rate.roundingMode !== "half-expand"
  ) {
    throw new TransactionsServiceError(
      "INVALID_EXCHANGE_RATE",
      "The exchange-rate snapshot is incomplete or inconsistent.",
    );
  }

  try {
    convertMinorUnits({
      sourceAmountMinor: 0,
      sourceCurrency: baseCurrency,
      destinationCurrency: quoteCurrency,
      exchangeRate: rate,
    });
  } catch (error) {
    throw new TransactionsServiceError(
      "INVALID_EXCHANGE_RATE",
      "The exchange-rate snapshot contains an invalid rational value.",
      { exchangeRate: error.message },
    );
  }
}

function hasSameRateSnapshot(first, second) {
  if (!first || !second || typeof first !== "object" || typeof second !== "object") {
    return false;
  }
  const firstKeys = Object.keys(first).sort();
  const secondKeys = Object.keys(second).sort();
  return (
    firstKeys.length === secondKeys.length &&
    firstKeys.every(
      (key, index) =>
        key === secondKeys[index] && first[key] === second[key],
    )
  );
}

function prepareTransactionUpdate(existing, input) {
  const hasTransactionCurrency = Object.hasOwn(input || {}, "transactionCurrency");
  const hasTransactionAmount = Object.hasOwn(
    input || {},
    "transactionAmountMinor",
  );
  if (hasTransactionCurrency !== hasTransactionAmount) {
    throw new TransactionsServiceError(
      "CURRENCY_AWARE_UPDATE_REQUIRED",
      "A financial edit must include both the original amount and currency.",
    );
  }

  const storedSnapshot = validateStoredFinancialSnapshot(
    existing,
    existing.accountCurrencyAtTransaction ?? "ILS",
  );
  const needsCurrencyAwareEdit =
    storedSnapshot.transactionCurrency !== "ILS" ||
    storedSnapshot.accountCurrency !== "ILS";
  const referencesUnchanged =
    (input?.type ?? existing.type) === existing.type &&
    (input?.accountId ?? existing.accountId) === existing.accountId &&
    (input?.destinationAccountId ?? existing.destinationAccountId) ===
      existing.destinationAccountId;
  const originalAmountUnchanged = hasTransactionCurrency
    ? input.transactionCurrency === storedSnapshot.transactionCurrency &&
      input.transactionAmountMinor === storedSnapshot.transactionAmountMinor
    : input?.amountMinor === undefined ||
      input.amountMinor === existing.amountMinor;
  const suppliedRateUnchanged =
    input?.exchangeRate === undefined ||
    hasSameRateSnapshot(input.exchangeRate, storedSnapshot.rate);
  const accountAmountUnchanged =
    input?.amountMinor === undefined ||
    input.amountMinor === existing.amountMinor;
  const preserveSnapshot =
    referencesUnchanged &&
    originalAmountUnchanged &&
    suppliedRateUnchanged &&
    accountAmountUnchanged;

  if (
    needsCurrencyAwareEdit &&
    !preserveSnapshot &&
    (!hasTransactionCurrency || !hasTransactionAmount)
  ) {
    throw new TransactionsServiceError(
      "CURRENCY_AWARE_UPDATE_REQUIRED",
      "A non-ILS financial edit must include the original amount and currency.",
    );
  }

  const updateInput = preserveSnapshot
    ? {
        ...input,
        amountMinor: existing.amountMinor,
        transactionCurrency: storedSnapshot.transactionCurrency,
        transactionAmountMinor: storedSnapshot.transactionAmountMinor,
        exchangeRate: storedSnapshot.rate,
      }
    : input;

  return {
    details: validateTransactionInput(updateInput),
    preservedSnapshot: preserveSnapshot ? storedSnapshot : null,
  };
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

function validateStoredFinancialSnapshot(existing, sourceCurrency) {
  const transactionCurrency = existing.transactionCurrency;
  const transactionAmountMinor = existing.transactionAmountMinor;
  const accountCurrency = existing.accountCurrencyAtTransaction;
  const accountAmountMinor = existing.accountAmountMinor;

  if (
    !Object.hasOwn(existing, "transactionCurrency") ||
    !Object.hasOwn(existing, "transactionAmountMinor") ||
    !Object.hasOwn(existing, "transactionAmountMinorDigits") ||
    !Object.hasOwn(existing, "accountCurrencyAtTransaction") ||
    !Object.hasOwn(existing, "accountAmountMinor") ||
    !Object.hasOwn(existing, "accountAmountMinorDigits") ||
    !Object.hasOwn(existing, "exchangeRate") ||
    !isSupportedCurrency(transactionCurrency) ||
    !isSupportedCurrency(accountCurrency) ||
    accountCurrency !== sourceCurrency ||
    !Number.isSafeInteger(transactionAmountMinor) ||
    transactionAmountMinor <= 0 ||
    !Number.isSafeInteger(accountAmountMinor) ||
    accountAmountMinor <= 0 ||
    existing.transactionAmountMinorDigits !==
      getCurrency(transactionCurrency).minorUnitDigits ||
    existing.accountAmountMinorDigits !==
      getCurrency(accountCurrency).minorUnitDigits ||
    existing.amountMinor !== accountAmountMinor
  ) {
    throw new TransactionsServiceError(
      "INVALID_STORED_TRANSACTION_SNAPSHOT",
      "The stored transaction currency snapshot is inconsistent.",
    );
  }

  const rate = existing.exchangeRate;
  if (transactionCurrency === accountCurrency) {
    if (
      !rate ||
      rate.baseCurrency !== transactionCurrency ||
      rate.quoteCurrency !== accountCurrency ||
      rate.numerator !== 1 ||
      rate.denominator !== 1 ||
      !["intrinsic", "legacy"].includes(rate.sourceClass) ||
      typeof rate.provider !== "string" ||
      !rate.provider.trim() ||
      (rate.sourceClass === "intrinsic" &&
        rate.provider !== "mizan-intrinsic") ||
      (rate.sourceClass === "legacy" && rate.provider !== "mizan-legacy") ||
      rate.retrievedAt !== null ||
      (rate.sourceClass === "intrinsic" && rate.effectiveDate !== null) ||
      (rate.sourceClass === "legacy" &&
        (!isValidDate(rate.effectiveDate) ||
          rate.effectiveDate !== existing.date)) ||
      rate.roundingMode !== "none"
    ) {
      throw new TransactionsServiceError(
        "INVALID_STORED_TRANSACTION_SNAPSHOT",
        "The stored same-currency snapshot is invalid.",
      );
    }
  } else {
    try {
      validateCrossCurrencySnapshot(
        rate,
        transactionCurrency,
        accountCurrency,
      );
    } catch (error) {
      throw new TransactionsServiceError(
        "INVALID_STORED_TRANSACTION_SNAPSHOT",
        "The stored cross-currency snapshot is invalid.",
        { exchangeRate: error.message },
      );
    }
  }

  const converted = convertMinorUnits({
    sourceAmountMinor: transactionAmountMinor,
    sourceCurrency: transactionCurrency,
    destinationCurrency: accountCurrency,
    exchangeRate: rate,
  });
  if (converted.amountMinor !== accountAmountMinor) {
    throw new TransactionsServiceError(
      "INVALID_STORED_TRANSACTION_SNAPSHOT",
      "The stored converted amount does not match its exchange-rate snapshot.",
    );
  }

  if (existing.type === TRANSACTION_TYPES.transfer) {
    if (
      existing.sourceCurrencyAtTransaction !== accountCurrency ||
      existing.destinationCurrencyAtTransaction !== accountCurrency ||
      existing.sourceAmountMinor !== transactionAmountMinor ||
      existing.destinationAmountMinor !== transactionAmountMinor
    ) {
      throw new TransactionsServiceError(
        "INVALID_STORED_TRANSACTION_SNAPSHOT",
        "The stored transfer currency snapshot is inconsistent.",
      );
    }
  }

  return {
    transactionCurrency,
    transactionAmountMinor,
    accountCurrency,
    accountAmountMinor,
    rate,
  };
}

function applyStoredFinancialSnapshot(details, existing, snapshot) {
  details.transactionCurrency = snapshot.transactionCurrency;
  details.transactionAmountMinor = snapshot.transactionAmountMinor;
  details.transactionAmountMinorDigits =
    existing.transactionAmountMinorDigits ??
    getCurrency(snapshot.transactionCurrency).minorUnitDigits;
  details.accountCurrencyAtTransaction = snapshot.accountCurrency;
  details.accountAmountMinor = snapshot.accountAmountMinor;
  details.accountAmountMinorDigits =
    existing.accountAmountMinorDigits ??
    getCurrency(snapshot.accountCurrency).minorUnitDigits;
  details.amountMinor = existing.amountMinor;
  details.exchangeRate = snapshot.rate;

  if (existing.type === TRANSACTION_TYPES.transfer) {
    details.sourceAmountMinor = existing.sourceAmountMinor;
    details.destinationAmountMinor = existing.destinationAmountMinor;
    details.sourceCurrencyAtTransaction =
      existing.sourceCurrencyAtTransaction;
    details.destinationCurrencyAtTransaction =
      existing.destinationCurrencyAtTransaction;
  }
}

function getAccountCurrencyDetails(account) {
  const currencyCode = account.currencyCode ?? account.currency;
  const currency = getCurrency(currencyCode);
  if (
    (account.currency !== undefined && account.currency !== currencyCode) ||
    account.currencyMinorUnitDigits !== currency.minorUnitDigits
  ) {
    throw new TransactionsServiceError(
      "INVALID_ACCOUNT_CURRENCY",
      "The account currency metadata is inconsistent.",
    );
  }
  return { currencyCode, currency };
}

function loadReferences(
  transaction,
  details,
  existing = null,
  preservedSnapshot = null,
) {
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

    const {
      currencyCode: sourceCurrency,
      currency: sourceCurrencyDetails,
    } = getAccountCurrencyDetails(sourceAccount);
    if (
      existing?.accountId === details.accountId &&
      existing.accountCurrencyAtTransaction !== sourceCurrency
    ) {
      throw new TransactionsServiceError(
        "INVALID_STORED_TRANSACTION_SNAPSHOT",
        "The account currency no longer matches the transaction snapshot.",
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
      const { currencyCode: destinationCurrency } =
        getAccountCurrencyDetails(destinationAccount);
      if (
        sourceCurrency !== destinationCurrency ||
        details.transactionCurrency !== sourceCurrency
      ) {
        throw new TransactionsServiceError(
          "CROSS_CURRENCY_TRANSFER_NOT_IMPLEMENTED",
          "Transfers must use the same currency as both linked accounts.",
        );
      }

      if (preservedSnapshot) {
        applyStoredFinancialSnapshot(
          details,
          existing,
          preservedSnapshot,
        );
      } else {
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
      }
    } else {
      const accountCurrencyDetails = sourceCurrencyDetails;
      let exchangeRate;
      let converted;

      if (preservedSnapshot) {
        applyStoredFinancialSnapshot(
          details,
          existing,
          preservedSnapshot,
        );
      } else if (details.transactionCurrency === sourceCurrency) {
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
        validateCrossCurrencySnapshot(
          rate,
          details.transactionCurrency,
          sourceCurrency,
        );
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
          roundingMode: "half-expand",
        };
        if (converted.amountMinor === 0) {
          throw new TransactionsServiceError(
            "CONVERTED_AMOUNT_ROUNDS_TO_ZERO",
            "The converted amount is below the destination currency's minimum unit.",
          );
        }
      }

      if (!preservedSnapshot) {
        details.accountCurrencyAtTransaction = sourceCurrency;
        details.accountAmountMinorDigits =
          accountCurrencyDetails.minorUnitDigits;
        details.accountAmountMinor = converted.amountMinor;
        details.amountMinor = converted.amountMinor;
        details.exchangeRate = exchangeRate;
      }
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
    delete record.sourceAmountMinor;
    delete record.destinationAmountMinor;
    delete record.sourceCurrencyAtTransaction;
    delete record.destinationCurrencyAtTransaction;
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

          const {
            details,
            preservedSnapshot,
          } = prepareTransactionUpdate(existing, input);
          return loadReferences(
            transaction,
            details,
            existing,
            preservedSnapshot,
          ).then(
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
  const paidByCurrency = new Map();
  const receivedByCurrency = new Map();

  for (const record of history) {
    const account = accountsById.get(record.accountId);
    if (!account) {
      throw new TypeError(
        "An external party transaction references a missing account.",
      );
    }
    const currencyCode = account.currencyCode ?? account.currency;
    const currency = getCurrency(currencyCode);
    if (
      (account.currency !== undefined && account.currency !== currencyCode) ||
      account.currencyMinorUnitDigits !== currency.minorUnitDigits
    ) {
      throw new TypeError(
        "An external party account has inconsistent currency metadata.",
      );
    }
    if (
      record.accountCurrencyAtTransaction !== undefined &&
      record.accountCurrencyAtTransaction !== currencyCode
    ) {
      throw new TypeError(
        "An external party transaction has inconsistent account currency data.",
      );
    }
    const amountMinor = record.accountAmountMinor ?? record.amountMinor;
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
      throw new TypeError(
        "An external party transaction has an invalid account amount.",
      );
    }

    if (record.type === TRANSACTION_TYPES.expense) {
      paidByCurrency.set(
        currencyCode,
        (paidByCurrency.get(currencyCode) || 0n) + BigInt(amountMinor),
      );
    } else if (record.type === TRANSACTION_TYPES.income) {
      receivedByCurrency.set(
        currencyCode,
        (receivedByCurrency.get(currencyCode) || 0n) + BigInt(amountMinor),
      );
    } else {
      throw new TypeError(
        "An external party history contains a non-income or expense record.",
      );
    }
  }

  const paidMinor =
    paidByCurrency.size <= 1
      ? paidByCurrency.values().next().value ?? 0n
      : null;
  const receivedMinor =
    receivedByCurrency.size <= 1
      ? receivedByCurrency.values().next().value ?? 0n
      : null;

  return {
    transactions: history,
    paidMinor,
    receivedMinor,
    paidByCurrency,
    receivedByCurrency,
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
