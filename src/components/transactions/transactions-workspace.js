"use client";

import { useCallback, useEffect, useState } from "react";
import TransactionForm from "./transaction-form";
import TransactionRow from "./transaction-row";
import { listAccounts } from "@/services/accounts-service";
import { listExternalParties } from "@/services/external-parties-service";
import {
  createTransaction,
  deleteTransaction,
  listTransactions,
  TRANSACTION_TYPES,
  updateTransaction,
} from "@/services/transactions-service";

const typeLabels = {
  [TRANSACTION_TYPES.income]: "دخل",
  [TRANSACTION_TYPES.expense]: "مصروف",
  [TRANSACTION_TYPES.transfer]: "تحويل داخلي",
};

export default function TransactionsWorkspace() {
  const [transactions, setTransactions] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [parties, setParties] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [formMode, setFormMode] = useState(null);
  const [filters, setFilters] = useState({
    type: "all",
    accountId: "",
    partyId: "",
    fromDate: "",
    toDate: "",
    search: "",
  });
  const [pendingId, setPendingId] = useState(null);
  const [notice, setNotice] = useState(null);

  const refresh = useCallback(async (showLoading = false) => {
    if (showLoading) {
      setLoading(true);
    }
    setLoadError(false);
    try {
      const [loadedTransactions, loadedAccounts, loadedParties] =
        await Promise.all([
          listTransactions(),
          listAccounts(),
          listExternalParties({ includeArchived: true }),
        ]);
      setTransactions(loadedTransactions);
      setAccounts(loadedAccounts);
      setParties(loadedParties);
    } catch (error) {
      console.error("Unable to load MIZAN financial operations.", error);
      setLoadError(true);
    } finally {
      if (showLoading) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      listTransactions(),
      listAccounts(),
      listExternalParties({ includeArchived: true }),
    ])
      .then(([loadedTransactions, loadedAccounts, loadedParties]) => {
        if (active) {
          setTransactions(loadedTransactions);
          setAccounts(loadedAccounts);
          setParties(loadedParties);
        }
      })
      .catch((error) => {
        console.error("Unable to load MIZAN financial operations.", error);
        if (active) {
          setLoadError(true);
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const visibleTransactions = transactions.filter((transaction) => {
    if (filters.type !== "all" && transaction.type !== filters.type) {
      return false;
    }
    if (
      filters.accountId &&
      transaction.accountId !== filters.accountId &&
      transaction.destinationAccountId !== filters.accountId
    ) {
      return false;
    }
    if (
      filters.partyId &&
      transaction.externalPartyId !== filters.partyId
    ) {
      return false;
    }
    if (filters.fromDate && transaction.date < filters.fromDate) {
      return false;
    }
    if (filters.toDate && transaction.date > filters.toDate) {
      return false;
    }
    const query = filters.search.trim().toLocaleLowerCase("ar");
    const searchable = [
      transaction.description,
      transaction.accountName,
      transaction.destinationAccountName,
      transaction.externalPartyName,
      transaction.externalPaymentMethodLabel,
    ]
      .filter(Boolean)
      .join(" ")
      .toLocaleLowerCase("ar");
    return !query || searchable.includes(query);
  });

  async function handleSave(details) {
    try {
      if (formMode?.kind === "edit") {
        await updateTransaction(formMode.transaction.id, details);
        setNotice({ type: "success", text: "تم تحديث العملية." });
      } else {
        await createTransaction(details);
        setNotice({ type: "success", text: "تم تسجيل العملية." });
      }
      setFormMode(null);
      await refresh();
    } catch (error) {
      console.error("Unable to save MIZAN financial operation.", error);
      throw error;
    }
  }

  async function handleDelete(transaction) {
    setPendingId(transaction.id);
    setNotice(null);
    try {
      await deleteTransaction(transaction.id);
      setNotice({
        type: "success",
        text: "تم حذف العملية وأُعيد احتساب الأرصدة من السجل.",
      });
      await refresh();
    } catch (error) {
      console.error("Unable to delete MIZAN financial operation.", error);
      setNotice({ type: "error", text: "تعذر حذف العملية." });
    } finally {
      setPendingId(null);
    }
  }

  function updateFilter(name, value) {
    setFilters((current) => ({ ...current, [name]: value }));
  }

  return (
    <section className="space-y-6" aria-label="سجل العمليات المالية">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-muted">
          {transactions.length} عملية مسجلة · {visibleTransactions.length} ظاهرة
        </p>
        <button
          className="min-h-11 rounded-xl bg-brand px-5 text-sm font-semibold text-background hover:bg-brand-strong disabled:opacity-60"
          disabled={Boolean(pendingId)}
          onClick={() => {
            setNotice(null);
            setFormMode({ kind: "create" });
          }}
          type="button"
        >
          تسجيل عملية
        </button>
      </div>

      {notice ? (
        <p
          className={`rounded-xl border px-4 py-3 text-sm ${
            notice.type === "success"
              ? "border-brand/30 bg-brand-soft text-brand-strong"
              : "border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
          }`}
          role={notice.type === "error" ? "alert" : "status"}
        >
          {notice.text}
        </p>
      ) : null}

      {formMode ? (
        <TransactionForm
          key={
            formMode.kind === "edit"
              ? formMode.transaction.id
              : "new-transaction"
          }
          onCancel={() => setFormMode(null)}
          onSubmit={handleSave}
          transaction={formMode.kind === "edit" ? formMode.transaction : null}
        />
      ) : null}

      <section
        className="rounded-2xl border border-border bg-surface p-4 sm:p-5"
        aria-label="تصفية العمليات"
      >
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-muted" htmlFor="filter-type">
              نوع العملية
            </label>
            <select
              className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"
              id="filter-type"
              onChange={(event) => updateFilter("type", event.target.value)}
              value={filters.type}
            >
              <option value="all">كل الأنواع</option>
              {Object.entries(typeLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-muted" htmlFor="filter-account">
              الحساب
            </label>
            <select
              className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"
              id="filter-account"
              onChange={(event) => updateFilter("accountId", event.target.value)}
              value={filters.accountId}
            >
              <option value="">كل الحسابات</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                  {account.isArchived ? " (مؤرشف)" : ""}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-muted" htmlFor="filter-party">
              الطرف الخارجي
            </label>
            <select
              className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"
              id="filter-party"
              onChange={(event) => updateFilter("partyId", event.target.value)}
              value={filters.partyId}
            >
              <option value="">كل الأطراف</option>
              {parties.map((party) => (
                <option key={party.id} value={party.id}>
                  {party.name}
                  {party.isArchived ? " (مؤرشف)" : ""}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-muted" htmlFor="filter-from-date">
              من تاريخ
            </label>
            <input
              className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"
              id="filter-from-date"
              onChange={(event) => updateFilter("fromDate", event.target.value)}
              type="date"
              value={filters.fromDate}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-muted" htmlFor="filter-to-date">
              إلى تاريخ
            </label>
            <input
              className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"
              id="filter-to-date"
              onChange={(event) => updateFilter("toDate", event.target.value)}
              type="date"
              value={filters.toDate}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-muted" htmlFor="filter-search">
              بحث في الوصف والحساب والطرف
            </label>
            <input
              className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm"
              id="filter-search"
              onChange={(event) => updateFilter("search", event.target.value)}
              placeholder="اكتب كلمة للبحث"
              type="search"
              value={filters.search}
            />
          </div>
        </div>
      </section>

      {loading ? (
        <p className="rounded-2xl border border-border bg-surface p-6 text-sm text-muted" role="status">
          جارٍ تحميل سجل العمليات...
        </p>
      ) : loadError ? (
        <div
          className="rounded-2xl border border-red-300 bg-red-50 p-6 dark:border-red-900 dark:bg-red-950"
          role="alert"
        >
          <p className="text-sm text-red-800 dark:text-red-200">
            تعذر تحميل سجل العمليات من قاعدة البيانات المحلية.
          </p>
          <button
            className="mt-3 min-h-10 rounded-lg border border-red-300 px-4 text-sm font-semibold text-red-800 dark:border-red-800 dark:text-red-200"
            onClick={() => refresh(true)}
            type="button"
          >
            إعادة المحاولة
          </button>
        </div>
      ) : visibleTransactions.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface p-8 text-center">
          <h2 className="text-lg font-bold">
            {transactions.length ? "لا توجد عمليات مطابقة" : "لا توجد عمليات مسجلة"}
          </h2>
          <p className="mt-2 text-sm leading-6 text-muted">
            سجّل دخلًا أو مصروفًا أو تحويلًا داخليًا. العمليات لا تُرسل أموالًا فعليًا.
          </p>
          {!transactions.length ? (
            <button
              className="mt-4 min-h-11 rounded-xl bg-brand px-5 text-sm font-semibold text-background"
              onClick={() => setFormMode({ kind: "create" })}
              type="button"
            >
              تسجيل أول عملية
            </button>
          ) : null}
        </div>
      ) : (
        <div className="grid gap-3">
          {visibleTransactions.map((transaction) => (
            <TransactionRow
              key={transaction.id}
              onDelete={() => handleDelete(transaction)}
              onEdit={() => {
                setNotice(null);
                setFormMode({ kind: "edit", transaction });
              }}
              pending={Boolean(pendingId)}
              transaction={transaction}
            />
          ))}
        </div>
      )}
    </section>
  );
}
