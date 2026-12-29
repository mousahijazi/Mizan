import { formatCurrencyMinorUnits } from "@/utils/currency";

const accountTypeLabels = {
  cash: "نقدي",
  bank: "حساب بنكي",
};

const dateFormatter = new Intl.DateTimeFormat("ar-IL", {
  dateStyle: "medium",
});

export default function AccountCard({
  account,
  confirmingDelete,
  pending,
  onEdit,
  onRequestDelete,
  onCancelDelete,
  onConfirmDelete,
  onArchive,
  onRestore,
}) {
  const createdDate = dateFormatter.format(new Date(account.createdAt));
  const currencyCode = account.currencyCode ?? account.currency;

  return (
    <article className="rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="break-words text-lg font-bold text-foreground">
              {account.name}
            </h2>
            <span
              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                account.isArchived
                  ? "bg-background text-muted"
                  : "bg-brand-soft text-brand-strong"
              }`}
            >
              {account.isArchived ? "مؤرشف" : "نشط"}
            </span>
          </div>
          <p className="mt-2 text-sm text-muted">
            {accountTypeLabels[account.type]} · {currencyCode}
          </p>
        </div>

        <div className="min-w-36 text-start">
          <p className="text-xs font-medium text-muted">الرصيد الحالي</p>
          <p
            className="mt-1 text-xl font-bold tracking-tight text-foreground"
            dir="ltr"
          >
            {formatCurrencyMinorUnits(account.currentBalanceMinor, currencyCode)}
          </p>
          <p className="mt-1 text-xs text-muted">
            افتتاحي:{" "}
            <span dir="ltr">
              {formatCurrencyMinorUnits(account.openingBalanceMinor, currencyCode)}
            </span>
          </p>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
        <p className="text-xs text-muted">تاريخ الإنشاء: {createdDate}</p>
        <div className="flex flex-wrap gap-2">
          <button
            aria-label={`تعديل ${account.name}`}
            className="min-h-10 rounded-lg border border-border px-3 text-sm font-medium text-foreground transition hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50"
            disabled={pending}
            onClick={onEdit}
            type="button"
          >
            تعديل
          </button>
          {account.isArchived ? (
            <button
              aria-label={`استعادة ${account.name}`}
              className="min-h-10 rounded-lg border border-border px-3 text-sm font-medium text-foreground transition hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50"
              disabled={pending}
              onClick={onRestore}
              type="button"
            >
              استعادة
            </button>
          ) : (
            <button
              aria-label={`أرشفة ${account.name}`}
              className="min-h-10 rounded-lg border border-border px-3 text-sm font-medium text-foreground transition hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50"
              disabled={pending}
              onClick={onArchive}
              type="button"
            >
              أرشفة
            </button>
          )}
          <button
            aria-label={`حذف ${account.name}`}
            className="min-h-10 rounded-lg border border-red-300 px-3 text-sm font-medium text-red-700 transition hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 disabled:opacity-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950"
            disabled={pending}
            onClick={onRequestDelete}
            type="button"
          >
            حذف
          </button>
        </div>
      </div>

      {confirmingDelete ? (
        <div
          className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 dark:border-red-900 dark:bg-red-950/50"
          role="group"
          aria-label={`تأكيد حذف ${account.name}`}
        >
          <p className="text-sm font-semibold text-red-900 dark:text-red-200">
            هل تريد حذف هذا الحساب؟ لا يمكن التراجع عن هذا الإجراء.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              className="min-h-10 rounded-lg bg-red-700 px-4 text-sm font-semibold text-white hover:bg-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 focus-visible:ring-offset-2 disabled:opacity-50"
              disabled={pending}
              onClick={onConfirmDelete}
              type="button"
            >
              {pending ? "جارٍ التحقق..." : "تأكيد الحذف"}
            </button>
            <button
              className="min-h-10 rounded-lg px-4 text-sm font-medium text-foreground hover:bg-white/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50 dark:hover:bg-black/20"
              disabled={pending}
              onClick={onCancelDelete}
              type="button"
            >
              إلغاء
            </button>
          </div>
        </div>
      ) : null}
    </article>
  );
}
