"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import PaymentMethodForm from "./payment-method-form";
import PartyForm from "./party-form";
import TransactionRow, {
  formatTransactionDate,
} from "@/components/transactions/transaction-row";
import {
  createPaymentMethod,
  getExternalParty,
  removePaymentMethod,
  restorePaymentMethod,
  updateExternalParty,
  updatePaymentMethod,
} from "@/services/external-parties-service";
import {
  getPartyFinancialHistory,
} from "@/services/transactions-service";
import { formatCurrencyMinorUnits } from "@/utils/currency";

function formatCurrencyTotals(totals) {
  if (totals.size === 0) {
    return formatCurrencyMinorUnits(0, "ILS");
  }
  return [...totals]
    .map(([currencyCode, amountMinor]) =>
      formatCurrencyMinorUnits(amountMinor, currencyCode),
    )
    .join(" · ");
}

export default function PartyDetailsWorkspace({ partyId }) {
  const [party, setParty] = useState(null);
  const [history, setHistory] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [formMode, setFormMode] = useState(null);
  const [pendingMethodId, setPendingMethodId] = useState(null);
  const [confirmMethodId, setConfirmMethodId] = useState(null);
  const [notice, setNotice] = useState(null);

  const refresh = useCallback(async (showLoading = false) => {
    if (showLoading) {
      setLoading(true);
    }
    setLoadError(false);
    try {
      const [loadedParty, loadedHistory] = await Promise.all([
        getExternalParty(partyId),
        getPartyFinancialHistory(partyId),
      ]);
      setParty(loadedParty);
      setHistory(loadedHistory);
    } catch (error) {
      console.error("Unable to load MIZAN external party details.", error);
      setLoadError(true);
    } finally {
      if (showLoading) {
        setLoading(false);
      }
    }
  }, [partyId]);

  useEffect(() => {
    let active = true;
    Promise.all([
      getExternalParty(partyId),
      getPartyFinancialHistory(partyId),
    ])
      .then(([loadedParty, loadedHistory]) => {
        if (active) {
          setParty(loadedParty);
          setHistory(loadedHistory);
        }
      })
      .catch((error) => {
        console.error("Unable to load MIZAN external party details.", error);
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
  }, [partyId]);

  async function saveParty(details) {
    await updateExternalParty(partyId, details);
    setFormMode(null);
    setNotice({ type: "success", text: "تم تحديث بيانات الطرف." });
    await refresh();
  }

  async function saveMethod(details) {
    if (formMode.kind === "edit-method") {
      await updatePaymentMethod(formMode.method.id, details);
      setNotice({ type: "success", text: "تم تحديث طريقة الدفع." });
    } else {
      await createPaymentMethod(partyId, details);
      setNotice({ type: "success", text: "تمت إضافة طريقة الدفع." });
    }
    setFormMode(null);
    await refresh();
  }

  async function handleRemoveMethod(method) {
    setPendingMethodId(method.id);
    setNotice(null);
    try {
      const result = await removePaymentMethod(method.id);
      setConfirmMethodId(null);
      setNotice({
        type: "success",
        text: result.archived
          ? "تُستخدم الطريقة في سجل سابق، لذا أُرشفت بدل حذفها."
          : "تمت إزالة طريقة الدفع.",
      });
      await refresh();
    } catch (error) {
      console.error("Unable to remove MIZAN payment method.", error);
      setNotice({ type: "error", text: "تعذر إزالة طريقة الدفع." });
    } finally {
      setPendingMethodId(null);
    }
  }

  async function handleRestoreMethod(method) {
    setPendingMethodId(method.id);
    try {
      await restorePaymentMethod(method.id);
      setNotice({ type: "success", text: "تمت استعادة طريقة الدفع." });
      await refresh();
    } catch (error) {
      console.error("Unable to restore MIZAN payment method.", error);
      setNotice({ type: "error", text: "تعذر استعادة طريقة الدفع." });
    } finally {
      setPendingMethodId(null);
    }
  }

  if (loading) {
    return (
      <p className="rounded-2xl border border-border bg-surface p-6 text-sm text-muted" role="status">
        جارٍ تحميل تفاصيل الطرف...
      </p>
    );
  }

  if (loadError || !party || !history) {
    return (
      <div
        className="rounded-2xl border border-red-300 bg-red-50 p-6 dark:border-red-900 dark:bg-red-950"
        role="alert"
      >
        <p className="text-sm text-red-800 dark:text-red-200">
          {party ? "تعذر تحميل سجل الطرف." : "لم يتم العثور على هذا الطرف."}
        </p>
        <button
          className="mt-3 min-h-10 rounded-lg border border-red-300 px-4 text-sm font-semibold text-red-800 dark:border-red-800 dark:text-red-200"
          onClick={() => refresh(true)}
          type="button"
        >
          إعادة المحاولة
        </button>
        <Link className="ms-3 text-sm font-semibold text-brand" href="/parties">
          العودة إلى الأطراف
        </Link>
      </div>
    );
  }

  const paymentMethods = party.paymentMethods;

  return (
    <section className="space-y-6" aria-label={`تفاصيل ${party.name}`}>
      <Link
        className="inline-flex min-h-10 items-center text-sm font-semibold text-brand hover:underline"
        href="/parties"
      >
        ← قائمة الأطراف
      </Link>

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

      {formMode?.kind === "edit-party" ? (
        <PartyForm
          key={party.id}
          onCancel={() => setFormMode(null)}
          onSubmit={saveParty}
          party={party}
        />
      ) : null}
      {formMode?.kind === "new-method" || formMode?.kind === "edit-method" ? (
        <PaymentMethodForm
          key={formMode.method?.id || "new-method"}
          method={formMode.method || null}
          onCancel={() => setFormMode(null)}
          onSubmit={saveMethod}
        />
      ) : null}

      <section className="rounded-2xl border border-border bg-surface p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-bold">{party.name}</h2>
              <span className="rounded-full bg-background px-3 py-1 text-xs text-muted">
                {party.isArchived ? "مؤرشف" : "نشط"}
              </span>
            </div>
            {party.notes ? (
              <p className="mt-3 max-w-2xl whitespace-pre-wrap text-sm leading-6 text-muted">
                {party.notes}
              </p>
            ) : null}
          </div>
          <button
            className="min-h-10 rounded-lg border border-border px-3 text-sm font-semibold hover:bg-background"
            onClick={() => setFormMode({ kind: "edit-party" })}
            type="button"
          >
            تعديل البيانات
          </button>
        </div>
      </section>

      <section aria-labelledby="party-history-summary">
        <h2 className="mb-3 text-lg font-bold" id="party-history-summary">
          ملخص السجل المالي
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <SummaryCard
            label="دفعته لهذا الطرف"
            value={formatCurrencyTotals(history.paidByCurrency)}
          />
          <SummaryCard
            label="استلمته من هذا الطرف"
            value={formatCurrencyTotals(history.receivedByCurrency)}
          />
          <SummaryCard
            label="عدد العمليات المرتبطة"
            value={String(history.transactionCount)}
          />
          <SummaryCard
            label="أول / أحدث عملية"
            value={
              history.transactionCount
                ? `${formatTransactionDate(history.firstTransactionDate)} · ${formatTransactionDate(history.latestTransactionDate)}`
                : "لا توجد عمليات"
            }
          />
        </div>
        <p className="mt-3 text-xs leading-5 text-muted">
          هذه مجاميع تاريخية فقط، ولا تمثل دينًا أو مبلغًا مستحقًا.
        </p>
      </section>

      <section aria-labelledby="payment-methods-heading">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold" id="payment-methods-heading">
              طرق الدفع الخارجية
            </h2>
            <p className="mt-1 text-sm text-muted">
              بيانات تعريفية محلية فقط؛ لا تمثل حساباتك الشخصية ولا تتصل بمؤسسة مالية.
            </p>
          </div>
          {!party.isArchived ? (
            <button
              className="min-h-10 rounded-xl bg-brand px-4 text-sm font-semibold text-background hover:bg-brand-strong"
              onClick={() => setFormMode({ kind: "new-method" })}
              type="button"
            >
              إضافة طريقة
            </button>
          ) : null}
        </div>
        {paymentMethods.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border bg-surface p-6 text-sm text-muted">
            لا توجد طرق دفع محفوظة لهذا الطرف.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {paymentMethods.map((method) => (
              <article
                className="rounded-2xl border border-border bg-surface p-4"
                key={method.id}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="break-words font-semibold">{method.label}</h3>
                      {method.isArchived ? (
                        <span className="rounded-full bg-background px-2 py-1 text-xs text-muted">
                          مؤرشفة
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-xs text-muted">
                      {method.type === "bank_account"
                        ? "حساب بنكي"
                        : method.type === "mobile_wallet"
                          ? "محفظة هاتف"
                          : "أخرى"}
                    </p>
                  </div>
                </div>
                {method.identifier ? (
                  <p className="mt-3 break-all text-sm tabular-nums" dir="ltr">
                    {method.identifier}
                  </p>
                ) : null}
                {method.notes ? (
                  <p className="mt-2 whitespace-pre-wrap text-sm text-muted">
                    {method.notes}
                  </p>
                ) : null}
                <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-3">
                  {method.isArchived ? (
                    <button
                      className="min-h-9 rounded-lg border border-border px-3 text-sm font-medium hover:bg-background disabled:opacity-50"
                      disabled={Boolean(pendingMethodId) || party.isArchived}
                      onClick={() => handleRestoreMethod(method)}
                      type="button"
                    >
                      استعادة
                    </button>
                  ) : (
                    <button
                      className="min-h-9 rounded-lg border border-border px-3 text-sm font-medium hover:bg-background disabled:opacity-50"
                      disabled={Boolean(pendingMethodId) || party.isArchived}
                      onClick={() => setFormMode({ kind: "edit-method", method })}
                      type="button"
                    >
                      تعديل
                    </button>
                  )}
                  {!method.isArchived && !confirmMethodId ? (
                    <button
                      className="min-h-9 rounded-lg border border-red-300 px-3 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950"
                      disabled={Boolean(pendingMethodId) || party.isArchived}
                      onClick={() => setConfirmMethodId(method.id)}
                      type="button"
                    >
                      إزالة
                    </button>
                  ) : null}
                  {confirmMethodId === method.id ? (
                    <div
                      className="flex w-full flex-wrap items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 dark:border-red-900 dark:bg-red-950/50"
                      role="group"
                      aria-label={`تأكيد إزالة ${method.label}`}
                    >
                      <p className="me-auto text-sm text-red-900 dark:text-red-200">
                        إذا ارتبطت بمعاملة سابقة فستُؤرشف لحفظ السجل.
                      </p>
                      <button
                        className="min-h-9 rounded-lg bg-red-700 px-3 text-sm font-semibold text-white disabled:opacity-50"
                        disabled={Boolean(pendingMethodId)}
                        onClick={() => handleRemoveMethod(method)}
                        type="button"
                      >
                        {pendingMethodId === method.id
                          ? "جارٍ الإزالة..."
                          : "تأكيد الإزالة"}
                      </button>
                      <button
                        className="min-h-9 rounded-lg px-3 text-sm font-medium"
                        disabled={Boolean(pendingMethodId)}
                        onClick={() => setConfirmMethodId(null)}
                        type="button"
                      >
                        إلغاء
                      </button>
                    </div>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="party-transactions-heading">
        <h2 className="mb-3 text-lg font-bold" id="party-transactions-heading">
          سجل العمليات المرتبطة
        </h2>
        {history.transactions.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border bg-surface p-6 text-sm text-muted">
            لا توجد معاملات مرتبطة بهذا الطرف بعد.
          </p>
        ) : (
          <div className="grid gap-3">
            {history.transactions.map((transaction) => (
              <TransactionRow key={transaction.id} transaction={transaction} />
            ))}
          </div>
        )}
      </section>
    </section>
  );
}

function SummaryCard({ label, value }) {
  return (
    <div className="min-w-0 rounded-2xl border border-border bg-surface p-4">
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className="mt-2 break-words text-lg font-bold tabular-nums" dir={value === undefined ? undefined : "ltr"}>
        {value}
      </p>
    </div>
  );
}
