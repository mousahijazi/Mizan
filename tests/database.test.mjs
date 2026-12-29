import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { IDBFactory } from "fake-indexeddb";
import {
  closeDatabase,
  getObjectStore,
  openDatabase,
  requestToPromise,
  runReadTransaction,
  runWriteTransaction,
} from "../src/db/database.js";
import {
  DATABASE_NAME,
  DATABASE_VERSION,
  STORE_NAMES,
  upgradeDatabase,
} from "../src/db/schema.js";

beforeEach(() => {
  closeDatabase();
  globalThis.window = { indexedDB: new IDBFactory() };
});

afterEach(() => {
  closeDatabase();
  delete globalThis.window;
});

function openRequest(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function createVersionOneDatabase({ keepOpen = false } = {}) {
  const request = window.indexedDB.open(DATABASE_NAME, 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore("accounts", { keyPath: "id" });
  };
  const database = await openRequest(request);
  const transaction = database.transaction(
    "accounts",
    "readwrite",
  );
  const accounts = transaction.objectStore("accounts");
  await requestToPromise(
    accounts.add({
      id: "preserved-account",
      name: "اختبار",
      openingBalanceMinor: -2500,
    }),
  );
  if (keepOpen) {
    return database;
  }
  database.close();
}

test("initializes one shared database and performs isolated reads and writes", async () => {
  const firstOpen = openDatabase();
  assert.strictEqual(openDatabase(), firstOpen);

  const database = await firstOpen;
  for (const storeName of Object.values(STORE_NAMES)) {
    assert.equal(database.objectStoreNames.contains(storeName), true);
  }

  await runWriteTransaction(STORE_NAMES.accounts, (transaction) =>
    requestToPromise(
      getObjectStore(transaction, STORE_NAMES.accounts).add({
        id: "account-1",
        openingBalanceMinor: 125,
      }),
    ),
  );
  const accounts = await runReadTransaction(STORE_NAMES.accounts, (transaction) =>
    requestToPromise(
      getObjectStore(transaction, STORE_NAMES.accounts).getAll(),
    ),
  );
  assert.deepEqual(accounts, [{ id: "account-1", openingBalanceMinor: 125 }]);
});

test("rejects duplicate keys and leaves the existing record intact", async () => {
  const putAccount = (name) =>
    runWriteTransaction(STORE_NAMES.accounts, (transaction) =>
      requestToPromise(
        getObjectStore(transaction, STORE_NAMES.accounts).add({
          id: "duplicate",
          name,
          openingBalanceMinor: 100,
        }),
      ),
    );

  await putAccount("first");
  await assert.rejects(putAccount("second"), { name: "ConstraintError" });
  const account = await runReadTransaction(STORE_NAMES.accounts, (transaction) =>
    requestToPromise(
      getObjectStore(transaction, STORE_NAMES.accounts).get("duplicate"),
    ),
  );
  assert.equal(account.name, "first");
});

test("aborts a write transaction and rolls back requests already queued", async () => {
  const abortReason = new Error("synthetic transaction failure");

  await assert.rejects(
    runWriteTransaction(STORE_NAMES.settings, (transaction) =>
      requestToPromise(
        getObjectStore(transaction, STORE_NAMES.settings).put({
          key: "temporary",
          value: "not committed",
        }),
      ).then(() => {
        throw abortReason;
      }),
    ),
    (error) => error === abortReason,
  );

  const value = await runReadTransaction(STORE_NAMES.settings, (transaction) =>
    requestToPromise(
      getObjectStore(transaction, STORE_NAMES.settings).get("temporary"),
    ),
  );
  assert.equal(value, undefined);
});

test("rejects malformed requests and invalid store names", async () => {
  await assert.rejects(requestToPromise(null), TypeError);
  await assert.rejects(
    runReadTransaction("unknown-store", () => undefined),
    RangeError,
  );
});

test("reports blocked upgrades and safely abandons the request", async () => {
  const blocker = await createVersionOneDatabase({ keepOpen: true });

  await assert.rejects(openDatabase(), /upgrade is blocked/);
  blocker.close();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal((await openDatabase()).version, DATABASE_VERSION);
});

test("closes the active connection on version change", async () => {
  const database = await openDatabase();
  const upgradedDatabase = await openRequest(
    window.indexedDB.open(DATABASE_NAME, DATABASE_VERSION + 1),
  );

  assert.throws(
    () => database.transaction(STORE_NAMES.accounts),
    { name: "InvalidStateError" },
  );
  upgradedDatabase.close();
});

test("rolls back a failed upgrade without losing records and permits a retry", async () => {
  await createVersionOneDatabase();

  const failedUpgrade = new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      upgradeDatabase(request.result, request.transaction);
      request.transaction.abort();
    };
    request.onerror = () => resolve(request.error);
    request.onsuccess = () => {
      request.result.close();
      reject(new Error("The deliberately aborted migration unexpectedly succeeded."));
    };
  });
  assert.equal((await failedUpgrade).name, "AbortError");

  const database = await openDatabase();
  const account = await runReadTransaction(STORE_NAMES.accounts, (transaction) =>
    requestToPromise(
      getObjectStore(transaction, STORE_NAMES.accounts).get("preserved-account"),
    ),
  );
  assert.equal(database.version, DATABASE_VERSION);
  assert.equal(account.openingBalanceMinor, -2500);
});

test("aborts a malformed legacy migration without rewriting the existing account", async () => {
  const v2Request = window.indexedDB.open(DATABASE_NAME, 2);
  v2Request.onupgradeneeded = () => {
    v2Request.result.createObjectStore(STORE_NAMES.accounts, {
      keyPath: "id",
    });
  };
  const v2Database = await openRequest(v2Request);
  const writeTransaction = v2Database.transaction(
    STORE_NAMES.accounts,
    "readwrite",
  );
  await requestToPromise(
    writeTransaction
      .objectStore(STORE_NAMES.accounts)
      .add({
        id: "malformed-account",
        name: "عطل",
        openingBalanceMinor: 1.5,
      }),
  );
  v2Database.close();

  await assert.rejects(openDatabase(), /Unable to open|Aborted|malformed/i);

  const recoveryRequest = window.indexedDB.open(DATABASE_NAME, 2);
  const recovered = await openRequest(recoveryRequest);
  const readTransaction = recovered.transaction(
    STORE_NAMES.accounts,
    "readonly",
  );
  const account = await requestToPromise(
    readTransaction
      .objectStore(STORE_NAMES.accounts)
      .get("malformed-account"),
  );
  assert.equal(account.openingBalanceMinor, 1.5);
  recovered.close();
});
