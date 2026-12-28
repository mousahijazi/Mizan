export const DATABASE_NAME = "mizan-local";
export const DATABASE_VERSION = 2;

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
}
