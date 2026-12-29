import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { IDBFactory } from "fake-indexeddb";
import {
  archiveExternalParty,
  createExternalParty,
  createPaymentMethod,
  getExternalParty,
  removePaymentMethod,
  restoreExternalParty,
  restorePaymentMethod,
  updateExternalParty,
  updatePaymentMethod,
  validateExternalPartyInput,
  validatePaymentMethodInput,
} from "../src/services/external-parties-service.js";
import {
  archiveAccount,
  listAccounts,
  createAccount,
  deleteAccount,
  updateAccount,
} from "../src/services/accounts-service.js";
import { listAccountsWithCurrentBalances } from "../src/services/financial-summary-service.js";
import {
  createTransaction,
  deleteTransaction,
  getPartyFinancialHistory,
  getTransaction,
  listTransactions,
  TRANSACTION_TYPES,
  updateTransaction,
  validateTransactionInput,
} from "../src/services/transactions-service.js";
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

async function createFixture() {
  const wallet = await createAccount({
    name: "محفظتي",
    type: "cash",
    openingBalanceMinor: 15000,
  });
  const bank = await createAccount({
    name: "حساب البنك",
    type: "bank",
    openingBalanceMinor: 50000,
  });
  const party = await createExternalParty({
    name: "أحمد",
    notes: "متجر الحي",
  });
  const method = await createPaymentMethod(party.id, {
    label: "محفظة الهاتف",
    type: "mobile_wallet",
    identifier: "0591234567",
  });
  return { wallet, bank, party, method };
}

function operation(overrides = {}) {
  return {
    type: TRANSACTION_TYPES.expense,
    amountMinor: 1000,
    accountId: "wallet-id",
    date: "2026-05-10",
    description: "",
    ...overrides,
  };
}

test("creates free income and expense entries without requiring a party", async () => {
  const { wallet } = await createFixture();
  await createTransaction(
    operation({
      type: TRANSACTION_TYPES.income,
      amountMinor: 2000,
      accountId: wallet.id,
    }),
  );
  await createTransaction(
    operation({ amountMinor: 500, accountId: wallet.id }),
  );

  const summary = await listAccountsWithCurrentBalances();
  assert.equal(
    summary.accounts.find((account) => account.id === wallet.id)
      .currentBalanceMinor,
    16500,
  );
  assert.equal(summary.totalBalanceMinor, 66500n);
  assert.equal((await listTransactions()).length, 2);
});

test("preserves same-currency transaction amounts and exact intrinsic snapshots", async () => {
  const { wallet } = await createFixture();
  const expense = await createTransaction(
    operation({ accountId: wallet.id, amountMinor: 1000 }),
  );

  assert.equal(expense.transactionCurrency, "ILS");
  assert.equal(expense.transactionAmountMinor, 1000);
  assert.equal(expense.accountCurrencyAtTransaction, "ILS");
  assert.equal(expense.accountAmountMinor, 1000);
  assert.equal(expense.exchangeRate.numerator, 1);
  assert.equal(expense.exchangeRate.denominator, 1);
  assert.equal(expense.exchangeRate.sourceClass, "intrinsic");
});

test("preserves cross-currency originals and converted account amounts", async () => {
  const { wallet } = await createFixture();
  const expense = await createTransaction(
    operation({
      accountId: wallet.id,
      amountMinor: 500,
      transactionCurrency: "USD",
      transactionAmountMinor: 500,
      exchangeRate: {
        baseCurrency: "USD",
        quoteCurrency: "ILS",
        numerator: 333,
        denominator: 100,
        provider: "synthetic",
        retrievedAt: "2026-12-29T12:00:00.000Z",
        effectiveDate: "2026-12-29",
        sourceClass: "manual",
        originalPrecision: 6,
        roundingMode: "half-expand",
      },
    }),
  );

  assert.equal(expense.transactionCurrency, "USD");
  assert.equal(expense.transactionAmountMinor, 500);
  assert.equal(expense.accountCurrencyAtTransaction, "ILS");
  assert.equal(expense.accountAmountMinor, 1665);
  assert.equal(expense.amountMinor, 1665);
  assert.equal(expense.exchangeRate.numerator, 333);
  assert.equal(expense.exchangeRate.denominator, 100);
  assert.equal(expense.exchangeRate.sourceClass, "manual");

  const summary = await listAccountsWithCurrentBalances();
  assert.equal(
    summary.accounts.find((account) => account.id === wallet.id)
      .currentBalanceMinor,
    13335,
  );
});

test("returns account balances and totals grouped by currency", async () => {
  const ils = await createAccount({
    name: "حساب الشيكل",
    type: "cash",
    currencyCode: "ILS",
    openingBalanceMinor: -250,
  });
  const usd = await createAccount({
    name: "حساب الدولار",
    type: "bank",
    currencyCode: "USD",
    openingBalanceMinor: 1250,
  });
  const summary = await listAccountsWithCurrentBalances();

  assert.equal(summary.totalBalanceMinor, null);
  assert.equal(summary.accounts.find((account) => account.id === ils.id).currentBalanceMinor, -250);
  assert.equal(summary.accounts.find((account) => account.id === usd.id).currentBalanceMinor, 1250);
  assert.deepEqual(
    Object.fromEntries(summary.totalsByCurrency),
    { ILS: -250n, USD: 1250n },
  );
});

test("preserves the complete cross-currency snapshot on descriptive edits", async () => {
  const { wallet } = await createFixture();
  const transaction = await createTransaction(
    operation({
      accountId: wallet.id,
      amountMinor: 500,
      transactionCurrency: "USD",
      transactionAmountMinor: 500,
      exchangeRate: {
        baseCurrency: "USD",
        quoteCurrency: "ILS",
        numerator: 333,
        denominator: 100,
        provider: "synthetic",
        retrievedAt: "2026-12-29T12:00:00.000Z",
        effectiveDate: "2026-12-29",
        sourceClass: "manual",
        originalPrecision: 6,
        roundingMode: "half-expand",
      },
    }),
  );
  const originalSnapshot = {
    amountMinor: transaction.amountMinor,
    transactionAmountMinor: transaction.transactionAmountMinor,
    transactionAmountMinorDigits: transaction.transactionAmountMinorDigits,
    transactionCurrency: transaction.transactionCurrency,
    accountAmountMinor: transaction.accountAmountMinor,
    accountAmountMinorDigits: transaction.accountAmountMinorDigits,
    accountCurrencyAtTransaction: transaction.accountCurrencyAtTransaction,
    exchangeRate: transaction.exchangeRate,
  };

  const updated = await updateTransaction(
    transaction.id,
    operation({
      accountId: wallet.id,
      amountMinor: transaction.amountMinor,
      description: "وصف معدّل فقط",
    }),
  );

  for (const [key, value] of Object.entries(originalSnapshot)) {
    assert.deepEqual(updated[key], value, key);
  }
  assert.equal(updated.description, "وصف معدّل فقط");
});

test("refuses to edit an existing transaction with a malformed stored snapshot", async () => {
  const { wallet } = await createFixture();
  const transaction = await createTransaction(
    operation({
      accountId: wallet.id,
      amountMinor: 500,
      transactionCurrency: "USD",
      transactionAmountMinor: 500,
      exchangeRate: {
        baseCurrency: "USD",
        quoteCurrency: "ILS",
        numerator: 333,
        denominator: 100,
        provider: "synthetic",
        retrievedAt: "2026-12-29T12:00:00.000Z",
        effectiveDate: "2026-12-29",
        sourceClass: "manual",
        roundingMode: "half-expand",
      },
    }),
  );
  await runWriteTransaction(STORE_NAMES.transactions, (dbTransaction) => {
    const store = getObjectStore(dbTransaction, STORE_NAMES.transactions);
    return requestToPromise(
      store.put({
        ...transaction,
        exchangeRate: { ...transaction.exchangeRate, denominator: 0 },
      }),
    );
  });

  await assert.rejects(
    updateTransaction(
      transaction.id,
      operation({
        accountId: wallet.id,
        amountMinor: transaction.amountMinor,
        description: "لا تعدّل سجلًا غير صالح",
      }),
    ),
    { code: "INVALID_STORED_TRANSACTION_SNAPSHOT" },
  );
});

test("rejects incomplete financial edits to non-ILS transactions without changing stored data", async () => {
  const { wallet } = await createFixture();
  const transaction = await createTransaction(
    operation({
      accountId: wallet.id,
      amountMinor: 500,
      transactionCurrency: "USD",
      transactionAmountMinor: 500,
      exchangeRate: {
        baseCurrency: "USD",
        quoteCurrency: "ILS",
        numerator: 333,
        denominator: 100,
        provider: "synthetic",
        retrievedAt: "2026-12-29T12:00:00.000Z",
        effectiveDate: "2026-12-29",
        sourceClass: "manual",
        roundingMode: "half-expand",
      },
    }),
  );

  await assert.rejects(
    updateTransaction(
      transaction.id,
      operation({
        accountId: wallet.id,
        amountMinor: transaction.amountMinor + 1,
        description: "مبلغ غير مكتمل",
      }),
    ),
    { code: "CURRENCY_AWARE_UPDATE_REQUIRED" },
  );
  await assert.rejects(
    updateTransaction(
      transaction.id,
      operation({
        accountId: wallet.id,
        amountMinor: 600,
        transactionCurrency: "USD",
        transactionAmountMinor: 600,
      }),
    ),
    { code: "EXCHANGE_RATE_REQUIRED" },
  );
  assert.deepEqual(await getTransaction(transaction.id), transaction);
});

test("rejects cross-currency rates with missing or malformed provenance", async () => {
  const { wallet } = await createFixture();
  const validRate = {
    baseCurrency: "USD",
    quoteCurrency: "ILS",
    numerator: 333,
    denominator: 100,
    provider: "synthetic",
    retrievedAt: "2026-12-29T12:00:00.000Z",
    effectiveDate: "2026-12-29",
    sourceClass: "manual",
    roundingMode: "half-expand",
  };

  for (const exchangeRate of [
    { ...validRate, provider: "" },
    { ...validRate, sourceClass: "unknown" },
    { ...validRate, retrievedAt: null },
    { ...validRate, retrievedAt: "not-a-timestamp" },
    { ...validRate, effectiveDate: "2026-02-30" },
    { ...validRate, roundingMode: "half-up" },
    { ...validRate, denominator: 0 },
    { ...validRate, quoteCurrency: "JOD" },
  ]) {
    await assert.rejects(
      createTransaction(
        operation({
          accountId: wallet.id,
          amountMinor: 500,
          transactionCurrency: "USD",
          transactionAmountMinor: 500,
          exchangeRate,
        }),
      ),
      { code: "INVALID_EXCHANGE_RATE" },
    );
  }
});

test("rejects cross-currency transactions that round to zero account minor units", async () => {
  const { wallet } = await createFixture();
  await assert.rejects(
    createTransaction(
      operation({
        accountId: wallet.id,
        amountMinor: 1,
        transactionCurrency: "USD",
        transactionAmountMinor: 1,
        exchangeRate: {
          baseCurrency: "USD",
          quoteCurrency: "ILS",
          numerator: 1,
          denominator: 600,
          provider: "synthetic",
          retrievedAt: "2026-12-29T12:00:00.000Z",
          effectiveDate: "2026-12-29",
          sourceClass: "manual",
          roundingMode: "half-expand",
        },
      }),
    ),
    { code: "CONVERTED_AMOUNT_ROUNDS_TO_ZERO" },
  );
});

test("requires an exact snapshot for cross-currency transactions", async () => {
  const { wallet } = await createFixture();
  await assert.rejects(
    createTransaction(
      operation({
        accountId: wallet.id,
        transactionCurrency: "USD",
        transactionAmountMinor: 500,
      }),
    ),
    { code: "EXCHANGE_RATE_REQUIRED" },
  );
});

test("party and payment-method records do not change personal account balances", async () => {
  await createFixture();
  const summary = await listAccountsWithCurrentBalances();

  assert.equal(summary.totalBalanceMinor, 65000n);
  assert.equal(summary.accounts.reduce(
    (total, account) => total + account.currentBalanceMinor,
    0,
  ), 65000);
});

test("creates an associated operation with an optional party-owned payment method and snapshots its label", async () => {
  const { wallet, party, method } = await createFixture();
  const transaction = await createTransaction(
    operation({
      accountId: wallet.id,
      externalPartyId: party.id,
      externalPaymentMethodId: method.id,
    }),
  );

  assert.equal(transaction.externalPartyId, party.id);
  assert.equal(transaction.externalPartyNameSnapshot, "أحمد");
  assert.deepEqual(transaction.externalPaymentMethodSnapshot, {
    id: method.id,
    label: "محفظة الهاتف",
    type: "mobile_wallet",
    maskedIdentifier: "•••• 4567",
  });
});

test("validates party and payment-method details, including optional identifiers", async () => {
  assert.throws(() => validateExternalPartyInput(null), {
    code: "INVALID_PARTY",
  });
  assert.throws(
    () => validateExternalPartyInput({ name: "x".repeat(101) }),
    (error) =>
      error.code === "INVALID_PARTY" && Boolean(error.fieldErrors.name),
  );
  assert.throws(
    () =>
      validateExternalPartyInput({
        name: "متجر",
        notes: "x".repeat(501),
      }),
    (error) =>
      error.code === "INVALID_PARTY" && Boolean(error.fieldErrors.notes),
  );
  assert.throws(
    () => validatePaymentMethodInput({ label: "", type: "unknown" }),
    (error) =>
      error.code === "INVALID_PAYMENT_METHOD" &&
      Boolean(error.fieldErrors.label) &&
      Boolean(error.fieldErrors.type),
  );
  assert.throws(
    () =>
      validatePaymentMethodInput({
        label: "محفظة",
        type: "mobile_wallet",
        identifier: " ",
      }),
    (error) =>
      error.code === "INVALID_PAYMENT_METHOD" &&
      Boolean(error.fieldErrors.identifier),
  );
  assert.deepEqual(
    validatePaymentMethodInput({
      label: "نقد",
      type: "other",
      identifier: "",
    }),
    { label: "نقد", type: "other", identifier: "", notes: "" },
  );
});

test("creates a party without a payment method and keeps historical party snapshots", async () => {
  const { wallet } = await createFixture();
  const party = await createExternalParty({ name: "مخبز", notes: "" });
  const transaction = await createTransaction(
    operation({ accountId: wallet.id, externalPartyId: party.id }),
  );

  assert.equal(transaction.externalPartyNameSnapshot, "مخبز");
  assert.equal(transaction.externalPaymentMethodId, null);
  assert.equal(transaction.externalPaymentMethodSnapshot, null);

  await updateExternalParty(party.id, { name: "مخبز محدّث", notes: "عنوان جديد" });
  await archiveExternalParty(party.id);
  const saved = await getTransaction(transaction.id);

  assert.equal(saved.externalPartyNameSnapshot, "مخبز");
  assert.equal(saved.externalPaymentMethodSnapshot, null);
});

test("rejects invalid amounts, dates, party references, and mismatched methods", async () => {
  const { wallet, party, method } = await createFixture();
  assert.throws(
    () => validateTransactionInput(operation({ amountMinor: -1 })),
    { code: "INVALID_TRANSACTION" },
  );
  assert.throws(
    () => validateTransactionInput(operation({ date: "2026-02-30" })),
    { code: "INVALID_TRANSACTION" },
  );
  for (const amountMinor of [
    0,
    1.5,
    Number.MAX_SAFE_INTEGER + 1,
    Number.NaN,
  ]) {
    assert.throws(
      () => validateTransactionInput(operation({ amountMinor })),
      (error) =>
        error.code === "INVALID_TRANSACTION" &&
        Boolean(error.fieldErrors.amountMinor),
    );
  }

  await assert.rejects(
    createTransaction(
      operation({
        accountId: wallet.id,
        externalPartyId: "missing-party",
      }),
    ),
    { code: "PARTY_NOT_FOUND" },
  );
  await assert.rejects(
    createTransaction(
      operation({
        accountId: wallet.id,
        externalPartyId: party.id,
        externalPaymentMethodId: "missing-method",
      }),
    ),
    { code: "PAYMENT_METHOD_NOT_FOUND" },
  );
  const anotherParty = await createExternalParty({ name: "جهة أخرى" });
  await assert.rejects(
    createTransaction(
      operation({
        accountId: wallet.id,
        externalPartyId: anotherParty.id,
        externalPaymentMethodId: method.id,
      }),
    ),
    { code: "PAYMENT_METHOD_PARTY_MISMATCH" },
  );
  await assert.rejects(
    createTransaction(
      operation({
        accountId: wallet.id,
        externalPartyId: "missing-party",
      }),
    ),
    { code: "PARTY_NOT_FOUND" },
  );
});

test("rejects missing and archived source or destination account references", async () => {
  const { wallet, bank } = await createFixture();

  await assert.rejects(
    createTransaction(operation({ accountId: "missing-account" })),
    { code: "ACCOUNT_NOT_FOUND" },
  );
  await assert.rejects(
    createTransaction(
      operation({
        type: TRANSACTION_TYPES.transfer,
        accountId: wallet.id,
        destinationAccountId: "missing-account",
      }),
    ),
    { code: "ACCOUNT_NOT_FOUND" },
  );

  await archiveAccount(wallet.id);
  await assert.rejects(
    createTransaction(operation({ accountId: wallet.id })),
    { code: "ACCOUNT_ARCHIVED" },
  );
  await assert.rejects(
    createTransaction(
      operation({
        type: TRANSACTION_TYPES.transfer,
        accountId: bank.id,
        destinationAccountId: wallet.id,
      }),
    ),
    { code: "ACCOUNT_ARCHIVED" },
  );
});

test("defers cross-currency transfers without changing same-currency behavior", async () => {
  const { wallet } = await createFixture();
  const usdAccount = await createAccount({
    name: "حساب الدولار",
    type: "bank",
    currencyCode: "USD",
    openingBalanceMinor: 10000,
  });

  await assert.rejects(
    createTransaction(
      operation({
        type: TRANSACTION_TYPES.transfer,
        amountMinor: 500,
        accountId: wallet.id,
        destinationAccountId: usdAccount.id,
      }),
    ),
    { code: "CROSS_CURRENCY_TRANSFER_NOT_IMPLEMENTED" },
  );
});

test("requires transfer amounts to use the currency of both linked accounts", async () => {
  const first = await createAccount({
    name: "دولار أول",
    type: "bank",
    currencyCode: "USD",
    openingBalanceMinor: 10000,
  });
  const second = await createAccount({
    name: "دولار ثان",
    type: "cash",
    currencyCode: "USD",
    openingBalanceMinor: 0,
  });

  await assert.rejects(
    createTransaction(
      operation({
        type: TRANSACTION_TYPES.transfer,
        amountMinor: 500,
        accountId: first.id,
        destinationAccountId: second.id,
      }),
    ),
    { code: "CROSS_CURRENCY_TRANSFER_NOT_IMPLEMENTED" },
  );
  const transfer = await createTransaction(
    operation({
      type: TRANSACTION_TYPES.transfer,
      amountMinor: 500,
      transactionCurrency: "USD",
      transactionAmountMinor: 500,
      accountId: first.id,
      destinationAccountId: second.id,
    }),
  );
  assert.equal(transfer.transactionCurrency, "USD");
  assert.equal(transfer.accountAmountMinor, 500);
  assert.equal(transfer.exchangeRate.sourceClass, "intrinsic");
});

test("records an internal transfer once and keeps total personal money unchanged", async () => {
  const { wallet, bank } = await createFixture();
  const transfer = await createTransaction(
    operation({
      type: TRANSACTION_TYPES.transfer,
      amountMinor: 5000,
      accountId: wallet.id,
      destinationAccountId: bank.id,
    }),
  );
  const summary = await listAccountsWithCurrentBalances();

  assert.equal(transfer.type, "transfer");
  assert.equal(transfer.destinationAccountId, bank.id);
  assert.equal(summary.accounts.find((account) => account.id === wallet.id).currentBalanceMinor, 10000);
  assert.equal(summary.accounts.find((account) => account.id === bank.id).currentBalanceMinor, 55000);
  assert.equal(summary.totalBalanceMinor, 65000n);
  assert.equal((await listTransactions()).length, 1);
  assert.throws(
    () =>
      validateTransactionInput(
        operation({
          type: TRANSACTION_TYPES.transfer,
          destinationAccountId: "wallet-id",
          accountId: "wallet-id",
        }),
      ),
    { code: "INVALID_TRANSACTION" },
  );
});

test("account opening balances and deletion are protected by both sides of transfers", async () => {
  const { wallet, bank } = await createFixture();
  await createTransaction(
    operation({
      type: TRANSACTION_TYPES.transfer,
      accountId: wallet.id,
      destinationAccountId: bank.id,
      amountMinor: 1000,
    }),
  );

  await assert.rejects(deleteAccount(bank.id), {
    code: "ACCOUNT_HAS_TRANSACTIONS",
  });
  await assert.rejects(
    updateAccount(bank.id, {
      name: bank.name,
      type: bank.type,
      openingBalanceMinor: 60000,
    }),
    { code: "ACCOUNT_HAS_TRANSACTIONS" },
  );
  await archiveAccount(wallet.id);
  assert.equal((await listAccountsWithCurrentBalances()).totalBalanceMinor, 65000n);
});

test("rejects archived accounts and external associations on transfers", async () => {
  const { wallet, bank } = await createFixture();
  const { archiveAccount } = await import("../src/services/accounts-service.js");
  await archiveAccount(bank.id);

  await assert.rejects(
    createTransaction(
      operation({
        type: TRANSACTION_TYPES.transfer,
        accountId: wallet.id,
        destinationAccountId: bank.id,
      }),
    ),
    { code: "ACCOUNT_ARCHIVED" },
  );
  assert.throws(
    () =>
      validateTransactionInput(
        operation({
          type: TRANSACTION_TYPES.transfer,
          destinationAccountId: "bank-id",
          externalPartyId: "party-id",
        }),
      ),
    { code: "INVALID_TRANSACTION" },
  );
});

test("edits and deletes income and expense records with balances derived from current history", async () => {
  const { wallet } = await createFixture();
  const income = await createTransaction(
    operation({
      type: TRANSACTION_TYPES.income,
      amountMinor: 2500,
      accountId: wallet.id,
    }),
  );
  const expense = await createTransaction(
    operation({ amountMinor: 1000, accountId: wallet.id }),
  );

  await updateTransaction(
    income.id,
    operation({
      type: TRANSACTION_TYPES.income,
      amountMinor: 3500,
      accountId: wallet.id,
      description: "تحديث",
    }),
  );
  assert.equal(
    (await listAccountsWithCurrentBalances()).accounts.find(
      (account) => account.id === wallet.id,
    ).currentBalanceMinor,
    17500,
  );

  await deleteTransaction(expense.id);
  assert.equal(
    (await listAccountsWithCurrentBalances()).accounts.find(
      (account) => account.id === wallet.id,
    ).currentBalanceMinor,
    18500,
  );
  await deleteTransaction(income.id);
  assert.equal(
    (await listAccountsWithCurrentBalances()).accounts.find(
      (account) => account.id === wallet.id,
    ).currentBalanceMinor,
    15000,
  );
});

test("edits and deletes a transfer as one record, changing both derived account balances", async () => {
  const { wallet, bank } = await createFixture();
  const transfer = await createTransaction(
    operation({
      type: TRANSACTION_TYPES.transfer,
      amountMinor: 5000,
      accountId: wallet.id,
      destinationAccountId: bank.id,
    }),
  );

  await updateTransaction(
    transfer.id,
    operation({
      type: TRANSACTION_TYPES.transfer,
      amountMinor: 2500,
      accountId: bank.id,
      destinationAccountId: wallet.id,
    }),
  );
  let summary = await listAccountsWithCurrentBalances();
  assert.equal(summary.accounts.find((account) => account.id === wallet.id).currentBalanceMinor, 17500);
  assert.equal(summary.accounts.find((account) => account.id === bank.id).currentBalanceMinor, 47500);
  assert.equal(summary.totalBalanceMinor, 65000n);

  await deleteTransaction(transfer.id);
  summary = await listAccountsWithCurrentBalances();
  assert.equal(summary.accounts.find((account) => account.id === wallet.id).currentBalanceMinor, 15000);
  assert.equal(summary.accounts.find((account) => account.id === bank.id).currentBalanceMinor, 50000);
});

test("protects the party history and payment method reference after removal", async () => {
  const { wallet, party, method } = await createFixture();
  const transaction = await createTransaction(
    operation({
      accountId: wallet.id,
      externalPartyId: party.id,
      externalPaymentMethodId: method.id,
    }),
  );
  await updatePaymentMethod(method.id, {
    label: "محفظة محدّثة",
    type: "mobile_wallet",
    identifier: "0590000000",
  });
  await updateExternalParty(party.id, { name: "أحمد محدّث", notes: "تغيير لاحق" });
  await archiveExternalParty(party.id);
  const editedTransaction = await updateTransaction(
    transaction.id,
    operation({
      accountId: wallet.id,
      externalPartyId: party.id,
      externalPaymentMethodId: method.id,
      description: "ملاحظة معدلة",
    }),
  );
  assert.equal(editedTransaction.externalPartyNameSnapshot, "أحمد");
  assert.equal(editedTransaction.externalPaymentMethodSnapshot.label, "محفظة الهاتف");

  const removal = await removePaymentMethod(method.id);
  assert.deepEqual(removal, { removed: false, archived: true });
  const saved = await updateTransaction(
    transaction.id,
    operation({
      accountId: wallet.id,
      externalPartyId: party.id,
      externalPaymentMethodId: method.id,
      description: "بعد الأرشفة",
    }),
  );
  assert.equal(saved.externalPaymentMethodId, method.id);
  assert.equal(saved.externalPartyNameSnapshot, "أحمد");
  assert.equal(saved.externalPaymentMethodSnapshot.label, "محفظة الهاتف");
  assert.equal((await getExternalParty(party.id)).paymentMethods[0].isArchived, true);

  closeDatabase();
  assert.equal((await getTransaction(transaction.id)).id, transaction.id);

  await deleteTransaction(transaction.id);
  assert.deepEqual(await removePaymentMethod(method.id), {
    removed: true,
    archived: false,
  });
});

test("manages multiple methods, party edits, archive and restore without touching balances", async () => {
  const { wallet, party } = await createFixture();
  const secondMethod = await createPaymentMethod(party.id, {
    label: "حساب احتياطي",
    type: "bank_account",
    identifier: "123456789",
  });
  const updatedParty = await updateExternalParty(party.id, {
    name: "أحمد Kabda",
    notes: "محدّث",
  });
  await updatePaymentMethod(secondMethod.id, {
    label: "حساب البنك",
    type: "bank_account",
    identifier: "987654321",
  });

  assert.equal(updatedParty.name, "أحمد Kabda");
  assert.equal((await getExternalParty(party.id)).paymentMethods.length, 2);
  await archiveExternalParty(party.id);
  await assert.rejects(
    createTransaction(
      operation({ accountId: wallet.id, externalPartyId: party.id }),
    ),
    { code: "PARTY_ARCHIVED" },
  );
  await restoreExternalParty(party.id);
  await restorePaymentMethod(secondMethod.id);
  await createTransaction(
    operation({ accountId: wallet.id, externalPartyId: party.id }),
  );
  await createTransaction(
    operation({
      type: TRANSACTION_TYPES.income,
      amountMinor: 300,
      accountId: wallet.id,
      externalPartyId: party.id,
    }),
  );

  const history = await getPartyFinancialHistory(party.id);
  assert.equal(history.paidMinor, 1000n);
  assert.equal(history.receivedMinor, 300n);
  assert.equal(history.transactionCount, 2);
  assert.equal(history.firstTransactionDate, "2026-05-10");
  assert.equal(history.latestTransactionDate, "2026-05-10");
  assert.equal(
    (await listAccountsWithCurrentBalances()).accounts.find(
      (account) => account.id === wallet.id,
    ).currentBalanceMinor,
    14300,
  );
  assert.equal((await listAccounts()).length, 2);
});

test("groups external-party totals by each linked account currency", async () => {
  const { wallet } = await createFixture();
  const party = await createExternalParty({ name: "متجر متعدد العملات" });
  const usdAccount = await createAccount({
    name: "حساب الدولار",
    type: "bank",
    currencyCode: "USD",
    openingBalanceMinor: 50000,
  });
  const jodAccount = await createAccount({
    name: "حساب الدينار",
    type: "cash",
    currencyCode: "JOD",
    openingBalanceMinor: 100000,
  });

  await createTransaction(
    operation({
      accountId: wallet.id,
      amountMinor: 10000,
      externalPartyId: party.id,
    }),
  );
  await createTransaction(
    operation({
      accountId: usdAccount.id,
      amountMinor: 1250,
      transactionCurrency: "USD",
      transactionAmountMinor: 1250,
      externalPartyId: party.id,
    }),
  );
  await createTransaction(
    operation({
      type: TRANSACTION_TYPES.income,
      accountId: jodAccount.id,
      amountMinor: 1001,
      transactionCurrency: "JOD",
      transactionAmountMinor: 1001,
      externalPartyId: party.id,
    }),
  );

  const history = await getPartyFinancialHistory(party.id);
  assert.deepEqual(
    Object.fromEntries(history.paidByCurrency),
    { ILS: 10000n, USD: 1250n },
  );
  assert.deepEqual(
    Object.fromEntries(history.receivedByCurrency),
    { JOD: 1001n },
  );
  assert.equal(history.paidMinor, null);
  assert.equal(history.receivedMinor, 1001n);
});

test("rejects a ledger operation that would make an account balance unsafe", async () => {
  const { wallet } = await createFixture();
  const largeAccount = await createAccount({
    name: "حساب كبير",
    type: "bank",
    openingBalanceMinor: Number.MAX_SAFE_INTEGER,
  });

  await assert.rejects(
    createTransaction(
      operation({
        type: TRANSACTION_TYPES.income,
        amountMinor: 1,
        accountId: largeAccount.id,
      }),
    ),
    { code: "BALANCE_OUT_OF_RANGE" },
  );
  assert.equal((await listTransactions()).length, 0);
  assert.equal(
    (await listAccountsWithCurrentBalances()).accounts.find(
      (account) => account.id === wallet.id,
    ).currentBalanceMinor,
    15000,
  );
});
