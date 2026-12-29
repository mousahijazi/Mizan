export const DATABASE_NAME = "mizan-local";
export const DATABASE_VERSION = 3;

export const STORE_NAMES = Object.freeze({
  accounts: "accounts",
  transactions: "transactions",
  bills: "bills",
  settings: "settings",
  externalParties: "externalParties",
  externalPaymentMethods: "externalPaymentMethods",
});

export const STORE_DEFINITIONS = Object.freeze([
  {
    name: STORE_NAMES.accounts,
    keyPath: "id",
    indexes: [{ name: "by-created-at", keyPath: "createdAt" }],
  },
  {
    name: STORE_NAMES.transactions,
    keyPath: "id",
    indexes: [
      { name: "by-date", keyPath: "date" },
      { name: "by-account-id", keyPath: "accountId" },
      { name: "by-category-id", keyPath: "categoryId" },
      { name: "by-type", keyPath: "type" },
      { name: "by-destination-account-id", keyPath: "destinationAccountId" },
      { name: "by-external-party-id", keyPath: "externalPartyId" },
      {
        name: "by-external-payment-method-id",
        keyPath: "externalPaymentMethodId",
      },
    ],
  },
  {
    name: STORE_NAMES.bills,
    keyPath: "id",
    indexes: [
      { name: "by-due-date", keyPath: "dueDate" },
      { name: "by-status", keyPath: "status" },
    ],
  },
  {
    name: STORE_NAMES.settings,
    keyPath: "key",
    indexes: [],
  },
  {
    name: STORE_NAMES.externalParties,
    keyPath: "id",
    indexes: [
      { name: "by-name", keyPath: "name" },
      { name: "by-is-archived", keyPath: "isArchived" },
    ],
  },
  {
    name: STORE_NAMES.externalPaymentMethods,
    keyPath: "id",
    indexes: [
      { name: "by-party-id", keyPath: "partyId" },
      { name: "by-is-archived", keyPath: "isArchived" },
    ],
  },
]);

function abortMigration(transaction, error) {
  try {
    transaction.abort();
  } catch (abortError) {
    throw new AggregateError(
      [error, abortError],
      "The currency migration and transaction abort both failed.",
    );
  }
  throw error;
}

function hasOwn(record, key) {
  return Object.prototype.hasOwnProperty.call(record, key);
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

function requireOptionalLegacyValue(record, key, expected, message) {
  if (hasOwn(record, key) && record[key] !== expected) {
    throw new TypeError(message);
  }
}

function validateLegacyAccount(account) {
  if (
    !account ||
    typeof account.id !== "string" ||
    !account.id.trim() ||
    !Number.isSafeInteger(account.openingBalanceMinor)
  ) {
    throw new TypeError(
      "A legacy account is malformed and cannot be migrated safely.",
    );
  }

  requireOptionalLegacyValue(
    account,
    "currency",
    "ILS",
    "A legacy account contains unsupported currency metadata.",
  );
  requireOptionalLegacyValue(
    account,
    "currencyCode",
    "ILS",
    "A legacy account contains unsupported currency metadata.",
  );
  requireOptionalLegacyValue(
    account,
    "currencyMinorUnitDigits",
    2,
    "A legacy account contains inconsistent currency precision.",
  );
}

function validateLegacyExchangeRate(record, rate) {
  if (
    !rate ||
    typeof rate !== "object" ||
    Array.isArray(rate) ||
    rate.baseCurrency !== "ILS" ||
    rate.quoteCurrency !== "ILS" ||
    rate.numerator !== 1 ||
    rate.denominator !== 1 ||
    typeof rate.provider !== "string" ||
    !rate.provider.trim() ||
    rate.retrievedAt !== null ||
    !["legacy", "intrinsic"].includes(rate.sourceClass) ||
    (rate.sourceClass === "legacy" &&
      (rate.provider !== "mizan-legacy" ||
        rate.effectiveDate !== record.date)) ||
    (rate.sourceClass === "intrinsic" &&
      (rate.provider !== "mizan-intrinsic" || rate.effectiveDate !== null)) ||
    rate.roundingMode !== "none" ||
    (rate.originalPrecision !== undefined && rate.originalPrecision !== 2)
  ) {
    throw new TypeError(
      "A legacy transaction contains an invalid exchange-rate snapshot.",
    );
  }
}

function validateLegacyTransaction(record, accountIds) {
  if (
    !record ||
    typeof record.id !== "string" ||
    !record.id.trim() ||
    !["income", "expense", "transfer"].includes(record.type) ||
    !Number.isSafeInteger(record.amountMinor) ||
    record.amountMinor <= 0 ||
    typeof record.accountId !== "string" ||
    !accountIds.has(record.accountId) ||
    !isValidDate(record.date)
  ) {
    throw new TypeError(
      "A legacy transaction is malformed and cannot be migrated safely.",
    );
  }

  requireOptionalLegacyValue(
    record,
    "transactionCurrency",
    "ILS",
    "A legacy transaction contains unsupported transaction currency data.",
  );
  requireOptionalLegacyValue(
    record,
    "transactionAmountMinor",
    record.amountMinor,
    "A legacy transaction contains an inconsistent original amount.",
  );
  requireOptionalLegacyValue(
    record,
    "transactionAmountMinorDigits",
    2,
    "A legacy transaction contains inconsistent original precision.",
  );
  requireOptionalLegacyValue(
    record,
    "accountCurrencyAtTransaction",
    "ILS",
    "A legacy transaction contains unsupported account currency data.",
  );
  requireOptionalLegacyValue(
    record,
    "accountAmountMinor",
    record.amountMinor,
    "A legacy transaction contains an inconsistent account amount.",
  );
  requireOptionalLegacyValue(
    record,
    "accountAmountMinorDigits",
    2,
    "A legacy transaction contains inconsistent account precision.",
  );
  if (hasOwn(record, "exchangeRate")) {
    validateLegacyExchangeRate(record, record.exchangeRate);
  }

  if (record.type === "transfer") {
    if (
      typeof record.destinationAccountId !== "string" ||
      !accountIds.has(record.destinationAccountId) ||
      record.destinationAccountId === record.accountId
    ) {
      throw new TypeError(
        "A legacy transfer has invalid source or destination accounts.",
      );
    }
    requireOptionalLegacyValue(
      record,
      "sourceAmountMinor",
      record.amountMinor,
      "A legacy transfer contains an inconsistent source amount.",
    );
    requireOptionalLegacyValue(
      record,
      "destinationAmountMinor",
      record.amountMinor,
      "A legacy transfer contains an inconsistent destination amount.",
    );
    requireOptionalLegacyValue(
      record,
      "sourceCurrencyAtTransaction",
      "ILS",
      "A legacy transfer contains an unsupported source currency.",
    );
    requireOptionalLegacyValue(
      record,
      "destinationCurrencyAtTransaction",
      "ILS",
      "A legacy transfer contains an unsupported destination currency.",
    );
  } else if (
    record.destinationAccountId !== undefined ||
    record.sourceAmountMinor !== undefined ||
    record.destinationAmountMinor !== undefined ||
    record.sourceCurrencyAtTransaction !== undefined ||
    record.destinationCurrencyAtTransaction !== undefined
  ) {
    throw new TypeError(
      "A non-transfer legacy transaction contains transfer-only fields.",
    );
  }

  if (
    hasOwn(record, "legacyMigrationVersion") &&
    record.legacyMigrationVersion !== 3
  ) {
    throw new TypeError(
      "A legacy transaction contains an inconsistent migration version.",
    );
  }
}

function migrateLegacyCurrencyData(database, transaction, fromVersion) {
  const state = {
    accountsComplete: false,
    transactionsComplete: false,
    accountCount: 0,
    transactionCount: 0,
    accountIds: new Set(),
  };

  const completeMigration = () => {
    if (!state.accountsComplete || !state.transactionsComplete) {
      return;
    }

    const settingsStore = getSettingsStore(database, transaction);
    settingsStore.put({
      key: "currency-migration",
      status: "complete",
      fromVersion,
      toVersion: DATABASE_VERSION,
      startedAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
      recordCounts: {
        accounts: state.accountCount,
        transactions: state.transactionCount,
      },
    });
  };

  function migrateTransactions() {
    const transactionsStore = transaction.objectStore(
      STORE_NAMES.transactions,
    );
    const transactionCursor = transactionsStore.openCursor();
    transactionCursor.onsuccess = () => {
      const cursor = transactionCursor.result;
      if (!cursor) {
        state.transactionsComplete = true;
        completeMigration();
        return;
      }

      try {
        const record = cursor.value;
        validateLegacyTransaction(record, state.accountIds);
        const migrated = {
          ...record,
          transactionCurrency: "ILS",
          transactionAmountMinor: record.amountMinor,
          transactionAmountMinorDigits: 2,
          accountCurrencyAtTransaction: "ILS",
          accountAmountMinor: record.amountMinor,
          accountAmountMinorDigits: 2,
          exchangeRate: record.exchangeRate ?? {
            baseCurrency: "ILS",
            quoteCurrency: "ILS",
            numerator: 1,
            denominator: 1,
            provider: "mizan-legacy",
            retrievedAt: null,
            effectiveDate: record.date,
            sourceClass: "legacy",
            originalPrecision: 2,
            roundingMode: "none",
          },
          legacyMigrationVersion: 3,
        };

        if (record.type === "transfer") {
          migrated.sourceAmountMinor = record.amountMinor;
          migrated.destinationAmountMinor = record.amountMinor;
          migrated.sourceCurrencyAtTransaction = "ILS";
          migrated.destinationCurrencyAtTransaction = "ILS";
        }

        state.transactionCount += 1;
        cursor.update(migrated);
        cursor.continue();
      } catch (error) {
        abortMigration(transaction, error);
      }
    };
    transactionCursor.onerror = () => {
      abortMigration(
        transaction,
        transactionCursor.error ||
          new Error("Unable to read legacy transactions during migration."),
      );
    };
  }

  const accountsStore = transaction.objectStore(STORE_NAMES.accounts);
  const accountCursor = accountsStore.openCursor();
  accountCursor.onsuccess = () => {
    const cursor = accountCursor.result;
    if (!cursor) {
      state.accountsComplete = true;
      migrateTransactions();
      return;
    }

    try {
      const account = cursor.value;
      validateLegacyAccount(account);
      state.accountCount += 1;
      state.accountIds.add(account.id);
      cursor.update({
        ...account,
        currency: "ILS",
        currencyCode: "ILS",
        currencyMinorUnitDigits: 2,
      });
      cursor.continue();
    } catch (error) {
      abortMigration(transaction, error);
    }
  };
  accountCursor.onerror = () => {
    abortMigration(
      transaction,
      accountCursor.error ||
        new Error("Unable to read legacy accounts during migration."),
    );
  };
}

function getSettingsStore(database, transaction) {
  if (!database.objectStoreNames.contains(STORE_NAMES.settings)) {
    throw new TypeError("The settings store is unavailable for migration.");
  }
  return transaction.objectStore(STORE_NAMES.settings);
}

export function upgradeDatabase(
  database,
  transaction,
  fromVersion = DATABASE_VERSION - 1,
) {
  if (!transaction) {
    throw new Error("The IndexedDB upgrade transaction is unavailable.");
  }

  for (const definition of STORE_DEFINITIONS) {
    const store = database.objectStoreNames.contains(definition.name)
      ? transaction.objectStore(definition.name)
      : database.createObjectStore(definition.name, {
          keyPath: definition.keyPath,
        });

    for (const index of definition.indexes) {
      if (!store.indexNames.contains(index.name)) {
        store.createIndex(index.name, index.keyPath);
      }
    }
  }

  migrateLegacyCurrencyData(database, transaction, fromVersion);
}
