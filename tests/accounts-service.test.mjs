import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { IDBFactory } from "fake-indexeddb";
import {
  AccountsServiceError,
  archiveAccount,
  createAccount,
  deleteAccount,
  getAccount,
  listAccounts,
  restoreAccount,
  updateAccount,
} from "../src/services/accounts-service.js";
import {
  closeDatabase,
  getObjectStore,
  requestToPromise,
  runWriteTransaction,
} from "../src/db/database.js";
import { STORE_NAMES } from "../src/db/schema.js";

beforeEach(() => {
  closeDatabase();
  globalThis.window = { indexedDB: new IDBFactory() };
});

afterEach(() => {
  closeDatabase();
  delete globalThis.window;
});

function accountDetails(overrides = {}) {
  return {
    name: "محفظتي",
    type: "cash",
    currency: "ILS",
    openingBalanceMinor: 10050,
    ...overrides,
  };
}

async function addTransactionReference(accountId) {
  return runWriteTransaction(STORE_NAMES.transactions, (transaction) =>
    requestToPromise(
      getObjectStore(transaction, STORE_NAMES.transactions).add({
        id: "test-transaction",
        accountId,
        date: "2026-12-28",
        amountMinor: 250,
      }),
    ),
  );
}

test("creates, retrieves, and lists a persisted account", async () => {
  const created = await createAccount(accountDetails());

  assert.match(created.id, /^[0-9a-f-]{36}$/i);
  assert.equal(created.openingBalanceMinor, 10050);
  assert.equal(created.currency, "ILS");
  assert.equal(created.isArchived, false);
  assert.equal(new Date(created.createdAt).toISOString(), created.createdAt);
  assert.equal(created.updatedAt, created.createdAt);
  assert.deepEqual(await getAccount(created.id), created);
  assert.deepEqual(await listAccounts(), [created]);
});

test("defaults the account currency to ILS", async () => {
  const account = await createAccount({
    name: "حساب نقدي",
    type: "cash",
    openingBalanceMinor: 0,
  });

  assert.equal(account.currency, "ILS");
});

test("persists explicit supported account currencies and precision", async () => {
  const account = await createAccount({
    name: "محفظة دينار",
    type: "cash",
    currencyCode: "JOD",
    openingBalanceMinor: 1001,
  });

  assert.equal(account.currencyCode, "JOD");
  assert.equal(account.currency, "JOD");
  assert.equal(account.currencyMinorUnitDigits, 3);
  assert.equal((await getAccount(account.id)).currencyCode, "JOD");

  await assert.rejects(
    createAccount(
      accountDetails({ currencyCode: "EUR", currency: "EUR" }),
    ),
    (error) =>
      error.code === "INVALID_ACCOUNT" &&
      Boolean(error.fieldErrors.currencyCode),
  );
});

test("allows currency changes only before transaction history exists", async () => {
  const account = await createAccount(
    accountDetails({ currencyCode: "ILS", currency: "ILS" }),
  );
  const updated = await updateAccount(
    account.id,
    accountDetails({ currencyCode: "USD", currency: "USD" }),
  );
  assert.equal(updated.currencyCode, "USD");
  assert.equal(updated.currencyMinorUnitDigits, 2);

  await addTransactionReference(account.id);
  await assert.rejects(
    updateAccount(
      account.id,
      accountDetails({ currencyCode: "JOD", currency: "JOD" }),
    ),
    { code: "ACCOUNT_CURRENCY_HAS_TRANSACTIONS" },
  );
});

test("persists negative opening balances and rejects malformed or unsafe values", async () => {
  const account = await createAccount(
    accountDetails({ name: "رصيد سالب", openingBalanceMinor: -5050 }),
  );
  assert.equal(account.openingBalanceMinor, -5050);

  for (const openingBalanceMinor of [
    undefined,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    1.5,
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    await assert.rejects(
      createAccount(accountDetails({ openingBalanceMinor })),
      (error) =>
        error.code === "INVALID_ACCOUNT" &&
        Boolean(error.fieldErrors.openingBalanceMinor),
    );
  }
});

test("updates account fields while preserving identity and creation time", async () => {
  const created = await createAccount(accountDetails());

  await runWriteTransaction(STORE_NAMES.accounts, (transaction) => {
    const account = { ...created, updatedAt: "2020-01-01T00:00:00.000Z" };
    return requestToPromise(
      getObjectStore(transaction, STORE_NAMES.accounts).put(account),
    );
  });

  const updated = await updateAccount(
    created.id,
    accountDetails({ name: "حساب البنك", type: "bank", openingBalanceMinor: -5000 }),
  );

  assert.equal(updated.id, created.id);
  assert.equal(updated.createdAt, created.createdAt);
  assert.notEqual(updated.updatedAt, "2020-01-01T00:00:00.000Z");
  assert.equal(updated.name, "حساب البنك");
  assert.equal(updated.openingBalanceMinor, -5000);
});

test("rejects invalid account details and invalid IDs", async () => {
  await assert.rejects(
    createAccount(accountDetails({ name: "  " })),
    (error) =>
      error instanceof AccountsServiceError &&
      error.code === "INVALID_ACCOUNT" &&
      Boolean(error.fieldErrors.name),
  );
  await assert.rejects(
    createAccount(accountDetails({ type: "credit-card" })),
    (error) => error.code === "INVALID_ACCOUNT" && Boolean(error.fieldErrors.type),
  );
  await assert.rejects(
    createAccount(accountDetails({ currency: "" })),
    (error) =>
      error.code === "INVALID_ACCOUNT" && Boolean(error.fieldErrors.currency),
  );
  await assert.rejects(
    createAccount(accountDetails({ openingBalanceMinor: 1.5 })),
    (error) =>
      error.code === "INVALID_ACCOUNT" &&
      Boolean(error.fieldErrors.openingBalanceMinor),
  );
  await assert.rejects(getAccount(""), { code: "INVALID_ACCOUNT_ID" });
});

test("enforces unique account IDs at the IndexedDB primary key", async () => {
  const created = await createAccount(accountDetails());

  await assert.rejects(
    runWriteTransaction(STORE_NAMES.accounts, (transaction) =>
      requestToPromise(
        getObjectStore(transaction, STORE_NAMES.accounts).add(created),
      ),
    ),
    { name: "ConstraintError" },
  );
});

test("deletes an account only when no transactions reference it", async () => {
  const created = await createAccount(accountDetails());
  assert.equal(await deleteAccount(created.id), created.id);
  await assert.rejects(getAccount(created.id), { code: "ACCOUNT_NOT_FOUND" });

  const linked = await createAccount(accountDetails({ name: "حساب مرتبط" }));
  await addTransactionReference(linked.id);

  await assert.rejects(deleteAccount(linked.id), {
    code: "ACCOUNT_HAS_TRANSACTIONS",
  });
  assert.equal((await getAccount(linked.id)).id, linked.id);
});

test("protects the opening balance after a transaction is linked", async () => {
  const account = await createAccount(accountDetails());
  await addTransactionReference(account.id);

  await assert.rejects(
    updateAccount(
      account.id,
      accountDetails({ openingBalanceMinor: 20000 }),
    ),
    { code: "ACCOUNT_HAS_TRANSACTIONS" },
  );

  const renamed = await updateAccount(
    account.id,
    accountDetails({ name: "اسم جديد" }),
  );
  assert.equal(renamed.name, "اسم جديد");
  assert.equal(renamed.openingBalanceMinor, account.openingBalanceMinor);
});

test("archives and restores an account without deleting it", async () => {
  const account = await createAccount(accountDetails());

  const archived = await archiveAccount(account.id);
  assert.equal(archived.isArchived, true);
  assert.equal((await listAccounts())[0].id, account.id);

  const restored = await restoreAccount(account.id);
  assert.equal(restored.isArchived, false);
  assert.equal((await getAccount(account.id)).id, account.id);
});

test("reports missing accounts for update and deletion", async () => {
  await assert.rejects(
    updateAccount("missing-account", accountDetails()),
    { code: "ACCOUNT_NOT_FOUND" },
  );
  await assert.rejects(deleteAccount("missing-account"), {
    code: "ACCOUNT_NOT_FOUND",
  });
});
