"use client";

import { useState } from "react";
import {
  getPaymentMethodTypeLabel,
  TRANSACTION_TYPES,
} from "@/services/transactions-service";
import { formatIlsAmount } from "@/utils/money";

const typeLabels = {
  [TRANSACTION_TYPES.income]: "دخل",
  [TRANSACTION_TYPES.expense]: "مصروف",
  [TRANSACTION_TYPES.transfer]: "تحويل داخلي",
};

const dateFormatter = new Intl.DateTimeFormat("ar-IL", {
  dateStyle: "medium",
});

export function formatTransactionDate(date) {
  return dateFormatter.format(new Date(`${date}T00:00:00`));
}

export default function TransactionRow({
  transaction,
  onEdit,
  onDelete,
  pending = false,
}) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const isExpense = transaction.type === TRANSACTION_TYPES.expense;
  const signedAmount = isExpense
    ? -transaction.amountMinor
    : transaction.amountMinor;

  return (
    <article className="rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold text-foreground">
              {typeLabels[transaction.type] || "عملية مالية"}
            </h2>
            <span className="rounded-full bg-background px-3 py-1 text-xs text-muted">
              {formatTransactionDate(transaction.date)}
            </span>
          </div>
          <p className="mt-2 text-sm leading-6 text-muted">
            {transaction.type === TRANSACTION_TYPES.transfer
              ? `من ${transaction.accountName} إلى ${transaction.destinationAccountName}`
              : transaction.accountName}
          </p>
          {transaction.externalPartyName ? (
            <p className="mt-1 text-sm text-muted">
              الطرف: {transaction.externalPartyName}
              {transaction.externalPaymentMethodLabel
                ? ` · ${transaction.externalPaymentMethodLabel}`
                : ""}
              {transaction.externalPaymentMethodSnapshot?.maskedIdentifier
                ? ` (${transaction.externalPaymentMethodSnapshot.maskedIdentifier})`
                : ""}
              {transaction.externalPaymentMethodSnapshot?.type
                ? ` · ${getPaymentMethodTypeLabel(transaction.externalPaymentMethodSnapshot.type)}`
                : ""}
            </p>
          ) : null}
          {transaction.description ? (
            <p className="mt-2 break-words text-sm text-foreground">
              {transaction.description}
            </p>
          ) : null}
        </div>
        <p
          className={`shrink-0 text-lg font-bold tabular-nums ${
            isExpense ? "text-red-700 dark:text-red-300" : "text-foreground"
          }`}
          dir="ltr"
        >
          {formatIlsAmount(signedAmount)}
        </p>
      </div>

      {onEdit || onDelete ? (
        <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-3">
          {onEdit ? (
            <button
              className="min-h-10 rounded-lg border border-border px-3 text-sm font-medium hover:bg-background disabled:opacity-50"
              disabled={pending}
              onClick={onEdit}
              type="button"
            >
              تعديل
            </button>
          ) : null}
          {onDelete && !confirmingDelete ? (
            <button
              className="min-h-10 rounded-lg border border-red-300 px-3 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950"
              disabled={pending}
              onClick={() => setConfirmingDelete(true)}
              type="button"
            >
              حذف
            </button>
          ) : null}
          {onDelete && confirmingDelete ? (
            <div
              className="flex w-full flex-wrap items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 dark:border-red-900 dark:bg-red-950/50"
              role="group"
              aria-label="تأكيد حذف العملية المالية"
            >
              <p className="me-auto text-sm text-red-900 dark:text-red-200">
                سيُعاد احتساب رصيد الحساب بعد الحذف. هل تريد المتابعة؟
              </p>
              <button
                className="min-h-10 rounded-lg bg-red-700 px-4 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                disabled={pending}
                onClick={async () => {
                  await onDelete();
                  setConfirmingDelete(false);
                }}
                type="button"
              >
                {pending ? "جارٍ الحذف..." : "تأكيد الحذف"}
              </button>
              <button
                className="min-h-10 rounded-lg px-3 text-sm font-medium text-foreground hover:bg-white/60 disabled:opacity-50 dark:hover:bg-black/20"
                disabled={pending}
                onClick={() => setConfirmingDelete(false)}
                type="button"
              >
                إلغاء
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
