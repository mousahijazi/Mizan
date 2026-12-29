import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { IDBFactory } from "fake-indexeddb";
import {
  closeDatabase,
  openDatabase,
  requestToPromise,
  runReadTransaction,
} from "../src/db/database.js";
import {
  DATABASE_NAME,
  DATABASE_VERSION,
  STORE_DEFINITIONS,
  STORE_NAMES,
} from "../src/db/schema.js";

afterEach(() => {
  closeDatabase();
  delete globalThis.window;
});

function createVersionOneDatabase() {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DATABASE_NAME, 1);

    request.onupgradeneeded = () => {
      const database = request.result;
      const accounts = database.createObjectStore("accounts", {
        keyPath: "id",
      });
      accounts.createIndex("by-created-at", "createdAt");

      const transactions = database.createObjectStore("transactions", {
        keyPath: "id",
      });
      transactions.createIndex("by-date", "date");
      transactions.createIndex("by-account-id", "accountId");
      transactions.createIndex("by-category-id", "categoryId");

      const bills = database.createObjectStore("bills", { keyPath: "id" });
      bills.createIndex("by-due-date", "dueDate");
      bills.createIndex("by-status", "status");

      database.createObjectStore("settings", { keyPath: "key" });
    };

    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      const transaction = database.transaction(
        ["accounts", "transactions"],
        "readwrite",
      );
      transaction.objectStore("accounts").add({
        id: "existing-account",
        name: "محفظتي",
        openingBalanceMinor: 12000,
        createdAt: "2026-01-01T00:00:00.000Z",
      });
      transaction.objectStore("transactions").add({
        id: "existing-transaction",
        type: "expense",
        accountId: "existing-account",
        date: "2026-01-02",
        amountMinor: 100,
      });
      transaction.oncomplete = () => {
        database.close();
        resolve();
      };
      transaction.onerror = () => reject(transaction.error);
    };
  });
}

async function createVersionTwoDatabase({
  accounts = [
    {
      id: "account-a",
      openingBalanceMinor: 12000,
      createdAt: "2026-01-01T00:00:00.000Z",
    },
    {
      id: "account-b",
      openingBalanceMinor: 500,
      createdAt: "2026-01-01T00:00:00.000Z",
    },
  ],
  transactions = [],
} = {}) {
  globalThis.window = { indexedDB: new IDBFactory() };
  const request = window.indexedDB.open(DATABASE_NAME, 2);
  request.onupgradeneeded = () => {
    const database = request.result;
    for (const definition of STORE_DEFINITIONS) {
      const store = database.createObjectStore(definition.name, {
        keyPath: definition.keyPath,
      });
      for (const index of definition.indexes) {
        store.createIndex(index.name, index.keyPath);
      }
    }
  };
  const database = await new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  await new Promise((resolve, reject) => {
    const write = database.transaction(
      [STORE_NAMES.accounts, STORE_NAMES.transactions],
      "readwrite",
    );
    for (const account of accounts) {
      write.objectStore(STORE_NAMES.accounts).add(account);
    }
    for (const transaction of transactions) {
      write.objectStore(STORE_NAMES.transactions).add(transaction);
    }
    write.oncomplete = resolve;
    write.onerror = () => reject(write.error);
    write.onabort = () => reject(write.error);
  });
  database.close();
}

test("upgrades v1 additively and preserves existing account and transaction records", async () => {
  globalThis.window = { indexedDB: new IDBFactory() };
  await createVersionOneDatabase();

  const database = await openDatabase();
  assert.equal(DATABASE_VERSION, 3);
  for (const storeName of Object.values(STORE_NAMES)) {
    assert.equal(database.objectStoreNames.contains(storeName), true);
  }
  assert.equal(
    database
      .transaction(STORE_NAMES.transactions)
      .objectStore(STORE_NAMES.transactions)
      .indexNames.contains("by-destination-account-id"),
    true,
  );
  assert.equal(
    database
      .transaction(STORE_NAMES.externalPaymentMethods)
      .objectStore(STORE_NAMES.externalPaymentMethods)
      .indexNames.contains("by-party-id"),
    true,
  );

  const [accounts, transactions] = await runReadTransaction(
    [STORE_NAMES.accounts, STORE_NAMES.transactions],
    (transaction) =>
      Promise.all([
        requestToPromise(
          transaction.objectStore(STORE_NAMES.accounts).getAll(),
        ),
        requestToPromise(
          transaction.objectStore(STORE_NAMES.transactions).getAll(),
        ),
      ]),
  );
  assert.equal(accounts[0].openingBalanceMinor, 12000);
  assert.equal(accounts[0].currencyCode, "ILS");
  assert.equal(accounts[0].currencyMinorUnitDigits, 2);
  assert.equal(transactions[0].amountMinor, 100);
  assert.equal(transactions[0].transactionCurrency, "ILS");
  assert.equal(transactions[0].accountCurrencyAtTransaction, "ILS");
  assert.equal(transactions[0].accountAmountMinor, 100);
  assert.equal(transactions[0].exchangeRate.numerator, 1);
  assert.equal(transactions[0].exchangeRate.denominator, 1);
  assert.equal(transactions[0].exchangeRate.sourceClass, "legacy");
  const migrationMarker = await runReadTransaction(
    STORE_NAMES.settings,
    (transaction) =>
      requestToPromise(
        transaction.objectStore(STORE_NAMES.settings).get("currency-migration"),
      ),
  );
  assert.equal(migrationMarker.fromVersion, 1);

  closeDatabase();
  const reopened = await openDatabase();
  assert.equal(reopened.version, DATABASE_VERSION);
  const reopenedAccounts = await runReadTransaction(
    STORE_NAMES.accounts,
    (transaction) =>
      requestToPromise(
        transaction.objectStore(STORE_NAMES.accounts).getAll(),
      ),
  );
  assert.equal(reopenedAccounts[0].openingBalanceMinor, 12000);
  assert.equal(reopenedAccounts[0].currencyCode, "ILS");
});

test("migrates a realistic v2 database and reopens without changing legacy amounts", async () => {
  await createVersionTwoDatabase({
    transactions: [
      {
        id: "income-1",
        type: "income",
        accountId: "account-a",
        date: "2026-06-01",
        amountMinor: 2500,
        externalPartyNameSnapshot: "محل",
      },
      {
        id: "expense-1",
        type: "expense",
        accountId: "account-a",
        date: "2026-06-02",
        amountMinor: 750,
      },
      {
        id: "transfer-1",
        type: "transfer",
        accountId: "account-a",
        destinationAccountId: "account-b",
        date: "2026-06-03",
        amountMinor: 400,
      },
    ],
  });

  let database = await openDatabase();
  const migrated = await runReadTransaction(
    [STORE_NAMES.accounts, STORE_NAMES.transactions],
    (transaction) =>
      Promise.all([
        requestToPromise(
          transaction.objectStore(STORE_NAMES.accounts).getAll(),
        ),
        requestToPromise(
          transaction.objectStore(STORE_NAMES.transactions).getAll(),
        ),
      ]),
  );
  assert.deepEqual(
    migrated[0].map((account) => account.currencyCode),
    ["ILS", "ILS"],
  );
  assert.equal(migrated[0][0].openingBalanceMinor, 12000);
  assert.equal(migrated[1].find((record) => record.id === "expense-1").amountMinor, 750);
  assert.equal(
    migrated[1].find((record) => record.id === "income-1")
      .externalPartyNameSnapshot,
    "محل",
  );
  const transfer = migrated[1].find((record) => record.id === "transfer-1");
  assert.equal(transfer.sourceAmountMinor, 400);
  assert.equal(transfer.destinationAmountMinor, 400);
  assert.equal(transfer.exchangeRate.sourceClass, "legacy");
  const marker = await runReadTransaction(
    STORE_NAMES.settings,
    (transaction) =>
      requestToPromise(
        transaction.objectStore(STORE_NAMES.settings).get("currency-migration"),
      ),
  );
  assert.equal(marker.fromVersion, 2);
  assert.equal(marker.toVersion, 3);
  closeDatabase();

  database = await openDatabase();
  assert.equal(database.version, DATABASE_VERSION);
  const reopened = await runReadTransaction(
    STORE_NAMES.transactions,
    (transaction) =>
      requestToPromise(
        transaction.objectStore(STORE_NAMES.transactions).get("expense-1"),
      ),
  );
  assert.equal(reopened.transactionAmountMinor, 750);
  assert.equal(reopened.exchangeRate.numerator, 1);
});

for (const scenario of [
  {
    name: "unsupported transaction type",
    transaction: {
      id: "bad-type",
      type: "refund",
      accountId: "account-a",
      date: "2026-06-01",
      amountMinor: 100,
    },
  },
  {
    name: "unsafe transaction amount",
    transaction: {
      id: "unsafe-amount",
      type: "expense",
      accountId: "account-a",
      date: "2026-06-01",
      amountMinor: Number.MAX_SAFE_INTEGER + 1,
    },
  },
  {
    name: "non-positive transaction amount",
    transaction: {
      id: "negative-amount",
      type: "expense",
      accountId: "account-a",
      date: "2026-06-01",
      amountMinor: -1,
    },
  },
  {
    name: "missing account reference",
    transaction: {
      id: "missing-account",
      type: "income",
      accountId: "absent",
      date: "2026-06-01",
      amountMinor: 100,
    },
  },
  {
    name: "invalid transfer endpoints",
    transaction: {
      id: "bad-transfer",
      type: "transfer",
      accountId: "account-a",
      destinationAccountId: "account-a",
      date: "2026-06-01",
      amountMinor: 100,
    },
  },
  {
    name: "inconsistent transaction currency metadata",
    transaction: {
      id: "bad-currency",
      type: "expense",
      accountId: "account-a",
      date: "2026-06-01",
      amountMinor: 100,
      transactionCurrency: "USD",
    },
  },
  {
    name: "inconsistent account amount metadata",
    transaction: {
      id: "bad-account-amount",
      type: "expense",
      accountId: "account-a",
      date: "2026-06-01",
      amountMinor: 100,
      accountAmountMinor: 99,
    },
  },
  {
    name: "malformed existing exchange-rate snapshot",
    transaction: {
      id: "bad-rate",
      type: "expense",
      accountId: "account-a",
      date: "2026-06-01",
      amountMinor: 100,
      exchangeRate: {
        baseCurrency: "ILS",
        quoteCurrency: "USD",
        numerator: 1,
        denominator: 0,
      },
    },
  },
]) {
  test(`aborts v2 migration for ${scenario.name} without partial writes`, async () => {
    await createVersionTwoDatabase({
      accounts: [
        {
          id: "account-a",
          openingBalanceMinor: 12000,
          createdAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      transactions: [scenario.transaction],
    });

    await assert.rejects(openDatabase(), /Unable to open/);
    const recovered = await new Promise((resolve, reject) => {
      const request = window.indexedDB.open(DATABASE_NAME, 2);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const read = recovered.transaction(
      [
        STORE_NAMES.accounts,
        STORE_NAMES.transactions,
        STORE_NAMES.settings,
      ],
      "readonly",
    );
    const [account, transaction, marker] = await Promise.all([
      requestToPromise(read.objectStore(STORE_NAMES.accounts).get("account-a")),
      requestToPromise(
        read.objectStore(STORE_NAMES.transactions).get(scenario.transaction.id),
      ),
      requestToPromise(
        read.objectStore(STORE_NAMES.settings).get("currency-migration"),
      ),
    ]);
    assert.equal(recovered.version, 2);
    assert.equal(account.currencyCode, undefined);
    assert.deepEqual(transaction, scenario.transaction);
    assert.equal(marker, undefined);
    recovered.close();
  });
}
