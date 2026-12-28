import assert from "node:assert/strict";
import test from "node:test";
import { calculateAccountBalances } from "../src/utils/account-balances.js";

const accounts = [
  { id: "wallet", openingBalanceMinor: 15000 },
  { id: "bank", openingBalanceMinor: 50000 },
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
    [{ id: "closed", openingBalanceMinor: 12500, isArchived: true }],
    [],
  );

  assert.equal(result.balances.get("closed"), 12500);
  assert.equal(result.totalBalanceMinor, 12500n);
});

test("keeps aggregate totals exact when the combined total exceeds Number's safe range", () => {
  const result = calculateAccountBalances(
    [
      { id: "first", openingBalanceMinor: Number.MAX_SAFE_INTEGER },
      { id: "second", openingBalanceMinor: 100 },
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
        [{ id: "large", openingBalanceMinor: Number.MAX_SAFE_INTEGER }],
        [{ type: "income", accountId: "large", amountMinor: 1 }],
      ),
    /supported range/,
  );
});
