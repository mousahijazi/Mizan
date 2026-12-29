import assert from "node:assert/strict";
import test from "node:test";
import { calculateAccountBalances } from "../src/utils/account-balances.js";

const accounts = [
  { id: "wallet", currencyCode: "ILS", currencyMinorUnitDigits: 2, openingBalanceMinor: 15000 },
  { id: "bank", currencyCode: "ILS", currencyMinorUnitDigits: 2, openingBalanceMinor: 50000 },
];

test("derives balances from income, expenses, and one linked transfer record", () => {
  const result = calculateAccountBalances(accounts, [
    { type: "expense", accountId: "wallet", amountMinor: 2500 },
    { type: "transfer", accountId: "wallet", destinationAccountId: "bank", amountMinor: 5000 },
    { type: "income", accountId: "wallet", amountMinor: 2000 },
  ]);

  assert.equal(result.balances.get("wallet"), 9500);
  assert.equal(result.balances.get("bank"), 55000);
  assert.equal(result.totalBalanceMinor, 64500n);
});

test("includes archived personal accounts and does not model external records as balances", () => {
  const result = calculateAccountBalances(
    [{ id: "closed", currencyCode: "ILS", currencyMinorUnitDigits: 2, openingBalanceMinor: 12500, isArchived: true }],
    [],
  );

  assert.equal(result.balances.get("closed"), 12500);
  assert.equal(result.totalBalanceMinor, 12500n);
});

test("keeps aggregate totals exact when the combined total exceeds Number's safe range", () => {
  const result = calculateAccountBalances(
    [
      { id: "first", currencyCode: "ILS", currencyMinorUnitDigits: 2, openingBalanceMinor: Number.MAX_SAFE_INTEGER },
      { id: "second", currencyCode: "ILS", currencyMinorUnitDigits: 2, openingBalanceMinor: 100 },
    ],
    [],
  );

  assert.equal(result.totalBalanceMinor, BigInt(Number.MAX_SAFE_INTEGER) + 100n);
});

test("rejects malformed entries and unsafe derived balances", () => {
  assert.throws(
    () =>
      calculateAccountBalances(accounts, [
        { type: "transfer", accountId: "wallet", amountMinor: 1 },
      ]),
    /invalid account references/,
  );
  assert.throws(
    () =>
      calculateAccountBalances(accounts, [
        { type: "refund", accountId: "wallet", amountMinor: 1 },
      ]),
    /unsupported type or invalid amount/,
  );
  assert.throws(
    () =>
      calculateAccountBalances(
        [{ id: "large", currencyCode: "ILS", currencyMinorUnitDigits: 2, openingBalanceMinor: Number.MAX_SAFE_INTEGER }],
        [{ type: "income", accountId: "large", amountMinor: 1 }],
      ),
    /supported range/,
  );
});

test("groups balances by currency without combining unlike minor units", () => {
  const result = calculateAccountBalances(
    [
      { id: "ils", currencyCode: "ILS", currencyMinorUnitDigits: 2, openingBalanceMinor: -10050 },
      { id: "usd", currencyCode: "USD", currencyMinorUnitDigits: 2, openingBalanceMinor: 2500 },
      { id: "jod", currencyCode: "JOD", currencyMinorUnitDigits: 3, openingBalanceMinor: 1001 },
      { id: "egp", currencyCode: "EGP", currencyMinorUnitDigits: 2, openingBalanceMinor: 500 },
    ],
    [],
  );

  assert.equal(result.totalBalanceMinor, null);
  assert.deepEqual(
    Object.fromEntries(result.totalsByCurrency),
    { ILS: -10050n, USD: 2500n, JOD: 1001n, EGP: 500n },
  );
});

test("returns a zero aggregate for an empty account collection", () => {
  const result = calculateAccountBalances([], []);
  assert.equal(result.totalBalanceMinor, 0n);
  assert.equal(result.totalsByCurrency.size, 0);
});

test("rejects missing and unsupported account currencies and mismatched transaction snapshots", () => {
  assert.throws(
    () => calculateAccountBalances([{ id: "missing", openingBalanceMinor: 0 }], []),
    /invalid balance data/,
  );
  assert.throws(
    () =>
      calculateAccountBalances(
        [{ id: "unknown", currencyCode: "EUR", currencyMinorUnitDigits: 2, openingBalanceMinor: 0 }],
        [],
      ),
    /unsupported currency/,
  );
  assert.throws(
    () =>
      calculateAccountBalances(accounts, [
        {
          type: "income",
          accountId: "wallet",
          accountAmountMinor: 1,
          accountCurrencyAtTransaction: "USD",
        },
      ]),
    /does not match its ledger account/,
  );
  assert.throws(
    () =>
      calculateAccountBalances(
        [
          {
            id: "bad-precision",
            currencyCode: "JOD",
            currencyMinorUnitDigits: 2,
            openingBalanceMinor: 0,
          },
        ],
        [],
      ),
    /inconsistent currency precision/,
  );
});

test("rejects transfers between accounts with different currencies", () => {
  assert.throws(
    () =>
      calculateAccountBalances(
        [
          { id: "ils", currencyCode: "ILS", currencyMinorUnitDigits: 2, openingBalanceMinor: 0 },
          { id: "usd", currencyCode: "USD", currencyMinorUnitDigits: 2, openingBalanceMinor: 0 },
        ],
        [
          {
            type: "transfer",
            accountId: "ils",
            destinationAccountId: "usd",
            amountMinor: 1,
          },
        ],
      ),
    /invalid amount|currency/i,
  );
});
