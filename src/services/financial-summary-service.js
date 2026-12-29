import {
  getObjectStore,
  requestToPromise,
  runReadTransaction,
} from "../db/database.js";
import { STORE_NAMES } from "../db/schema.js";
import { calculateAccountBalances } from "../utils/account-balances.js";

export async function listAccountsWithCurrentBalances() {
  const [accounts, transactions] = await runReadTransaction(
    [STORE_NAMES.accounts, STORE_NAMES.transactions],
    (transaction) =>
      Promise.all([
        requestToPromise(
          getObjectStore(transaction, STORE_NAMES.accounts).getAll(),
        ),
        requestToPromise(
          getObjectStore(transaction, STORE_NAMES.transactions).getAll(),
        ),
      ]),
  );
  const { balances, totalBalanceMinor, totalsByCurrency } = calculateAccountBalances(
    accounts,
    transactions,
  );
  const sortedAccounts = accounts
    .map((account) => ({
      ...account,
      currentBalanceMinor: balances.get(account.id),
    }))
    .sort((first, second) => {
      if (first.isArchived !== second.isArchived) {
        return Number(first.isArchived) - Number(second.isArchived);
      }
      return first.name.localeCompare(second.name, "ar");
    });

  return { accounts: sortedAccounts, totalBalanceMinor, totalsByCurrency };
}
