import { getCurrency } from "./currency.js";

const OPERATION_TYPES = new Set(["income", "expense", "transfer"]);
const MAX_SAFE_MINOR = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_MINOR = BigInt(Number.MIN_SAFE_INTEGER);

function assertSafeBalance(amountMinor) {
  if (amountMinor < MIN_SAFE_MINOR || amountMinor > MAX_SAFE_MINOR) {
    throw new RangeError("The calculated account balance exceeds the supported range.");
  }
}

export function calculateAccountBalances(accounts, transactions) {
  const balancesInMinor = new Map();
  const currencyByAccountId = new Map();

  for (const account of accounts) {
    const currencyCode = account.currencyCode ?? account.currency;
    if (
      typeof account.id !== "string" ||
      !Number.isSafeInteger(account.openingBalanceMinor) ||
      balancesInMinor.has(account.id) ||
      typeof currencyCode !== "string"
    ) {
      throw new TypeError("An account has invalid balance data.");
    }
    let currency;
    try {
      currency = getCurrency(currencyCode);
    } catch (error) {
      if (error instanceof RangeError) {
        throw new TypeError("An account has an unsupported currency.");
      }
      throw error;
    }
    if (account.currencyMinorUnitDigits !== currency.minorUnitDigits) {
      throw new TypeError("An account has inconsistent currency precision.");
    }
    balancesInMinor.set(account.id, BigInt(account.openingBalanceMinor));
    currencyByAccountId.set(account.id, currencyCode);
  }

  function apply(accountId, amountMinor) {
    if (!balancesInMinor.has(accountId)) {
      throw new TypeError("A transaction references a missing personal account.");
    }
    balancesInMinor.set(
      accountId,
      balancesInMinor.get(accountId) + BigInt(amountMinor),
    );
  }

  for (const entry of transactions) {
    const accountCurrency = currencyByAccountId.get(entry.accountId);
    const accountAmountMinor =
      entry.accountAmountMinor !== undefined
        ? entry.accountAmountMinor
        : entry.amountMinor;
    if (
      !OPERATION_TYPES.has(entry.type) ||
      !accountCurrency ||
      !Number.isSafeInteger(accountAmountMinor) ||
      accountAmountMinor <= 0
    ) {
      throw new TypeError(
        "A transaction has an unsupported type or invalid amount; balances cannot be calculated safely.",
      );
    }
    if (
      entry.accountCurrencyAtTransaction !== undefined &&
      entry.accountCurrencyAtTransaction !== accountCurrency
    ) {
      throw new TypeError(
        "A transaction account currency does not match its ledger account.",
      );
    }

    if (entry.type === "income") {
      apply(entry.accountId, accountAmountMinor);
    } else if (entry.type === "expense") {
      apply(entry.accountId, -BigInt(accountAmountMinor));
    } else {
      if (
        typeof entry.destinationAccountId !== "string" ||
        entry.destinationAccountId === entry.accountId
      ) {
        throw new TypeError("An internal transfer has invalid account references.");
      }
      const sourceAmount =
        entry.sourceAmountMinor !== undefined
          ? entry.sourceAmountMinor
          : accountAmountMinor;
      const destinationAmount =
        entry.destinationAmountMinor !== undefined
          ? entry.destinationAmountMinor
          : accountAmountMinor;
      const destinationCurrency = currencyByAccountId.get(
        entry.destinationAccountId,
      );
      if (
        !destinationCurrency ||
        destinationCurrency !== accountCurrency ||
        (entry.destinationCurrencyAtTransaction !== undefined &&
          entry.destinationCurrencyAtTransaction !== destinationCurrency) ||
        !Number.isSafeInteger(sourceAmount) ||
        sourceAmount <= 0 ||
        !Number.isSafeInteger(destinationAmount) ||
        destinationAmount <= 0
      ) {
        throw new TypeError(
          "A transfer has an invalid amount; balances cannot be calculated safely.",
        );
      }
      apply(entry.accountId, -BigInt(sourceAmount));
      apply(entry.destinationAccountId, BigInt(destinationAmount));
    }
  }

  const balances = new Map();
  const totalsByCurrency = new Map();
  for (const [accountId, balance] of balancesInMinor) {
    assertSafeBalance(balance);
    balances.set(accountId, Number(balance));
    const currencyCode = currencyByAccountId.get(accountId);
    totalsByCurrency.set(
      currencyCode,
      (totalsByCurrency.get(currencyCode) || 0n) + balance,
    );
  }

  const totalBalanceMinor =
    totalsByCurrency.size <= 1
      ? totalsByCurrency.values().next().value ?? 0n
      : null;

  return { balances, totalBalanceMinor, totalsByCurrency };
}
