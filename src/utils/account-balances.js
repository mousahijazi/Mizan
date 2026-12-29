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

  for (const account of accounts) {
    if (
      typeof account.id !== "string" ||
      !Number.isSafeInteger(account.openingBalanceMinor) ||
      balancesInMinor.has(account.id)
    ) {
      throw new TypeError("An account has invalid balance data.");
    }
    balancesInMinor.set(account.id, BigInt(account.openingBalanceMinor));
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
    const accountAmountMinor =
      entry.accountAmountMinor !== undefined
        ? entry.accountAmountMinor
        : entry.amountMinor;
    if (
      !OPERATION_TYPES.has(entry.type) ||
      !Number.isSafeInteger(accountAmountMinor) ||
      accountAmountMinor <= 0
    ) {
      throw new TypeError(
        "A transaction has an unsupported type or invalid amount; balances cannot be calculated safely.",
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
      if (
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
  let totalBalanceMinor = 0n;
  for (const [accountId, balance] of balancesInMinor) {
    assertSafeBalance(balance);
    balances.set(accountId, Number(balance));
    totalBalanceMinor += balance;
  }

  return { balances, totalBalanceMinor };
}
