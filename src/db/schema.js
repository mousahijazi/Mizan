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

function migrateLegacyCurrencyData(database, transaction) {
  const state = {
    accountsComplete: false,
    transactionsComplete: false,
    accountCount: 0,
    transactionCount: 0,
  };

  const completeMigration = () => {
    if (!state.accountsComplete || !state.transactionsComplete) {
      return;
    }

    const settingsStore = getSettingsStore(database, transaction);
    settingsStore.put({
      key: "currency-migration",
      status: "complete",
      fromVersion: DATABASE_VERSION - 1,
      toVersion: DATABASE_VERSION,
      startedAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
      recordCounts: {
        accounts: state.accountCount,
        transactions: state.transactionCount,
      },
    });
  };

  const accountsStore = transaction.objectStore(STORE_NAMES.accounts);
  const accountCursor = accountsStore.openCursor();
  accountCursor.onsuccess = () => {
    const cursor = accountCursor.result;
    if (!cursor) {
      state.accountsComplete = true;
      completeMigration();
      return;
    }

    try {
      const account = cursor.value;
      if (
        typeof account.id !== "string" ||
        !account.id.trim() ||
        !Number.isSafeInteger(account.openingBalanceMinor)
      ) {
        throw new TypeError(
          "A legacy account is malformed and cannot be migrated safely.",
        );
      }

      const existingCurrency =
        account.currencyCode ?? account.currency;
      if (existingCurrency && existingCurrency !== "ILS") {
        throw new RangeError(
          "A legacy account contains a currency that was not ILS.",
        );
      }

      state.accountCount += 1;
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
    abortMigration(transaction, accountCursor.error || new Error(
      "Unable to read legacy accounts during migration.",
    ));
  };

  const transactionsStore = transaction.objectStore(STORE_NAMES.transactions);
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
      if (
        typeof record.id !== "string" ||
        !record.id.trim() ||
        !Number.isSafeInteger(record.amountMinor)
      ) {
        throw new TypeError(
          "A legacy transaction is malformed and cannot be migrated safely.",
        );
      }

      const existingTransactionCurrency =
        record.transactionCurrency ?? "ILS";
      if (
        existingTransactionCurrency !== "ILS" ||
        (record.accountCurrencyAtTransaction &&
          record.accountCurrencyAtTransaction !== "ILS")
      ) {
        throw new RangeError(
          "A legacy transaction already contains unsupported currency metadata.",
        );
      }

      const migrated = {
        ...record,
        transactionCurrency: "ILS",
        transactionAmountMinor:
          record.transactionAmountMinor ?? record.amountMinor,
        transactionAmountMinorDigits: 2,
        accountCurrencyAtTransaction: "ILS",
        accountAmountMinor: record.accountAmountMinor ?? record.amountMinor,
        accountAmountMinorDigits: 2,
        exchangeRate: record.exchangeRate ?? {
          baseCurrency: "ILS",
          quoteCurrency: "ILS",
          numerator: 1,
          denominator: 1,
          provider: "mizan-legacy",
          retrievedAt: null,
          effectiveDate: record.date || null,
          sourceClass: "legacy",
          originalPrecision: 2,
          roundingMode: "none",
        },
        legacyMigrationVersion: 3,
      };

      if (record.type === "transfer") {
        migrated.sourceAmountMinor =
          record.sourceAmountMinor ?? record.amountMinor;
        migrated.destinationAmountMinor =
          record.destinationAmountMinor ?? record.amountMinor;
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
    abortMigration(transaction, transactionCursor.error || new Error(
      "Unable to read legacy transactions during migration.",
    ));
  };
}

function getSettingsStore(database, transaction) {
  if (!database.objectStoreNames.contains(STORE_NAMES.settings)) {
    throw new TypeError("The settings store is unavailable for migration.");
  }
  return transaction.objectStore(STORE_NAMES.settings);
}

export function upgradeDatabase(database, transaction) {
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

  migrateLegacyCurrencyData(database, transaction);
}
