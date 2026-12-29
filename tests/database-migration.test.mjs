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
