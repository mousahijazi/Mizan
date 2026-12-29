"use client";

import { useCallback, useEffect, useState } from "react";
import AccountCard from "./account-card";
import AccountForm from "./account-form";
import { formatCurrencyMinorUnits } from "@/utils/currency";
import {
  archiveAccount,
  createAccount,
  deleteAccount,
  restoreAccount,
  updateAccount,
} from "@/services/accounts-service";
import { listAccountsWithCurrentBalances } from "@/services/financial-summary-service";

function getAccountActionMessage(error) {
  switch (error.code) {
    case "ACCOUNT_HAS_TRANSACTIONS":
      return "لا يمكن حذف الحساب لأنه مرتبط بمعاملات مالية. يمكنك أرشفته بدلًا من ذلك.";
    case "ACCOUNT_NOT_FOUND":
      return "لم نتمكن من العثور على الحساب. حدّث القائمة وحاول مرة أخرى.";
    default:
      return "تعذر تنفيذ العملية. لم يتم تجاهل الخطأ؛ حاول مرة أخرى.";
  }
}

function getBalanceLoadMessage(error) {
  if (
    error instanceof TypeError &&
    error.message.includes("unsupported type")
  ) {
    return "يوجد سجل معاملة قديم أو غير معروف؛ حُفظ كما هو، لكن لا يمكن احتسابه بأمان ضمن الرصيد.";
  }
  if (error instanceof RangeError) {
    return "تعذر عرض الرصيد لأن قيمة أحد الحسابات تتجاوز النطاق العددي المدعوم.";
  }
  return "تعذر تحميل الحسابات أو احتساب أرصدتها من قاعدة البيانات المحلية.";
}

export default function AccountsWorkspace() {
  const [accounts, setAccounts] = useState([]);
  const [totalBalanceMinor, setTotalBalanceMinor] = useState(0);
  const [totalsByCurrency, setTotalsByCurrency] = useState(new Map());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [filter, setFilter] = useState("active");
  const [formMode, setFormMode] = useState(null);
  const [saving, setSaving] = useState(false);
  const [pendingAccountId, setPendingAccountId] = useState(null);
  const [deleteConfirmationId, setDeleteConfirmationId] = useState(null);
  const [notice, setNotice] = useState(null);

  const refreshAccounts = useCallback(async (showLoading = false) => {
    if (showLoading) {
      setLoading(true);
    }
    setLoadError("");

    try {
      const summary = await listAccountsWithCurrentBalances();
      setAccounts(summary.accounts);
      setTotalBalanceMinor(summary.totalBalanceMinor);
      setTotalsByCurrency(summary.totalsByCurrency);
    } catch (error) {
      console.error("Unable to load MIZAN account balances.", error);
      setLoadError(getBalanceLoadMessage(error));
    } finally {
      if (showLoading) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;

    listAccountsWithCurrentBalances()
      .then((summary) => {
        if (active) {
          setAccounts(summary.accounts);
          setTotalBalanceMinor(summary.totalBalanceMinor);
          setTotalsByCurrency(summary.totalsByCurrency);
        }
      })
      .catch((error) => {
        console.error("Unable to load MIZAN account balances.", error);
        if (active) {
          setLoadError(getBalanceLoadMessage(error));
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

  const visibleAccounts = accounts.filter((account) =>
    filter === "archived" ? account.isArchived : !account.isArchived,
  );
  const archivedCount = accounts.filter((account) => account.isArchived).length;
  const activeCount = accounts.length - archivedCount;

  async function handleFormSubmit(details) {
    try {
      if (formMode?.kind === "edit") {
        await updateAccount(formMode.account.id, details);
        setNotice({ type: "success", text: "تم تحديث الحساب بنجاح." });
      } else {
        await createAccount(details);
        setNotice({ type: "success", text: "تم إنشاء الحساب بنجاح." });
      }

      setFormMode(null);
      await refreshAccounts();
    } catch (error) {
      console.error("Unable to save MIZAN account.", error);
      throw error;
    }
  }

  async function handleAccountAction(account, action) {
    if (pendingAccountId) {
      return;
    }

    setPendingAccountId(account.id);
    setNotice(null);

    try {
      if (action === "archive") {
        await archiveAccount(account.id);
        setNotice({ type: "success", text: "تمت أرشفة الحساب." });
      } else if (action === "restore") {
        await restoreAccount(account.id);
        setNotice({ type: "success", text: "تمت استعادة الحساب." });
      } else if (action === "delete") {
        await deleteAccount(account.id);
        setNotice({ type: "success", text: "تم حذف الحساب." });
        setDeleteConfirmationId(null);
      }

      await refreshAccounts();
    } catch (error) {
      console.error(`Unable to ${action} MIZAN account.`, error);
      setNotice({ type: "error", text: getAccountActionMessage(error) });
    } finally {
      setPendingAccountId(null);
    }
  }

  return (
    <section className="space-y-6" aria-label="إدارة الحسابات">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-foreground">
            إجمالي الأرصدة الحالية:{" "}
            {totalsByCurrency.size > 0 ? (
              <span className="inline-flex flex-wrap gap-x-3 gap-y-1">
                {[...totalsByCurrency].map(([currencyCode, amountMinor]) => (
                  <span dir="ltr" key={currencyCode}>
                    {formatCurrencyMinorUnits(amountMinor, currencyCode)}
                  </span>
                ))}
              </span>
            ) : (
              <span dir="ltr">
                {formatCurrencyMinorUnits(totalBalanceMinor ?? 0n, "ILS")}
              </span>
            )}
          </p>
          <p className="text-sm text-muted">
            {activeCount} حساب نشط · {archivedCount} حساب مؤرشف
          </p>
          <p className="mt-1 text-xs text-muted">
            الإجمالي يشمل الحسابات المؤرشفة، ويُشتق من الأرصدة الافتتاحية وسجل العمليات.
          </p>
        </div>
        <button
          className="min-h-11 rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-background transition hover:bg-brand-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
          disabled={saving || Boolean(pendingAccountId)}
          onClick={() => {
            setNotice(null);
            setFormMode({ kind: "create" });
          }}
          type="button"
        >
          إضافة حساب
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
        <AccountForm
          key={
            formMode.kind === "edit" ? formMode.account.id : "new-account"
          }
          account={formMode.kind === "edit" ? formMode.account : null}
          onCancel={() => setFormMode(null)}
          onSubmit={handleFormSubmit}
          saving={saving}
          setSaving={setSaving}
        />
      ) : null}

      <div
        className="flex flex-wrap gap-2"
        role="group"
        aria-label="تصفية الحسابات"
      >
        <button
          aria-pressed={filter === "active"}
          className={`min-h-10 rounded-full px-4 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
            filter === "active"
              ? "bg-brand text-background"
              : "border border-border bg-surface text-foreground hover:bg-background"
          }`}
          onClick={() => setFilter("active")}
          type="button"
        >
          النشطة ({activeCount})
        </button>
        <button
          aria-pressed={filter === "archived"}
          className={`min-h-10 rounded-full px-4 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
            filter === "archived"
              ? "bg-brand text-background"
              : "border border-border bg-surface text-foreground hover:bg-background"
          }`}
          onClick={() => setFilter("archived")}
          type="button"
        >
          المؤرشفة ({archivedCount})
        </button>
      </div>

      {loading ? (
        <p className="rounded-2xl border border-border bg-surface p-6 text-sm text-muted" role="status">
          جارٍ تحميل الحسابات...
        </p>
      ) : loadError ? (
        <div
          className="rounded-2xl border border-red-300 bg-red-50 p-6 dark:border-red-900 dark:bg-red-950"
          role="alert"
        >
          <p className="text-sm text-red-800 dark:text-red-200">
            {loadError}
          </p>
          <button
            className="mt-3 min-h-10 rounded-lg border border-red-300 px-4 text-sm font-semibold text-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 dark:border-red-800 dark:text-red-200"
            onClick={() => refreshAccounts(true)}
            type="button"
          >
            إعادة المحاولة
          </button>
        </div>
      ) : visibleAccounts.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface p-8 text-center sm:p-10">
          <span
            aria-hidden="true"
            className="mx-auto grid size-12 place-items-center rounded-2xl bg-brand-soft text-xl font-bold text-brand-strong"
          >
            م
          </span>
          <h2 className="mt-4 text-lg font-bold text-foreground">
            {filter === "active"
              ? accounts.length === 0
                ? "ابدأ بإضافة حسابك الأول"
                : "لا توجد حسابات نشطة"
              : "لا توجد حسابات مؤرشفة"}
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted">
            {filter === "active"
              ? "أضف حسابًا نقديًا أو بنكيًا لتسجيل رصيده الافتتاحي."
              : "ستظهر هنا الحسابات التي أرشفتها، ويمكنك استعادتها لاحقًا."}
          </p>
          {filter === "active" ? (
            <button
              className="mt-5 min-h-11 rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-background hover:bg-brand-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
              onClick={() => setFormMode({ kind: "create" })}
              type="button"
            >
              إضافة حساب
            </button>
          ) : null}
        </div>
      ) : (
        <div className="grid gap-4">
          {visibleAccounts.map((account) => (
            <AccountCard
              account={account}
              confirmingDelete={deleteConfirmationId === account.id}
              key={account.id}
              onArchive={() => handleAccountAction(account, "archive")}
              onCancelDelete={() => setDeleteConfirmationId(null)}
              onConfirmDelete={() => handleAccountAction(account, "delete")}
              onEdit={() => {
                setNotice(null);
                setFormMode({ kind: "edit", account });
              }}
              onRequestDelete={() => {
                setNotice(null);
                setDeleteConfirmationId(account.id);
              }}
              onRestore={() => handleAccountAction(account, "restore")}
              pending={Boolean(pendingAccountId)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
