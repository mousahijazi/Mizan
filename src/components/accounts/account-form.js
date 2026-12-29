"use client";

import { useRef, useState } from "react";
import {
  ACCOUNT_CURRENCY,
  ACCOUNT_TYPES,
  validateAccountInput,
} from "@/services/accounts-service";
import {
  formatMinorUnits,
  getCurrency,
  parseDecimalToScaledMinor,
} from "@/utils/currency";

const typeLabels = {
  [ACCOUNT_TYPES.cash]: "نقدي",
  [ACCOUNT_TYPES.bank]: "حساب بنكي",
};

function getErrorMessage(error) {
  if (error.code === "ACCOUNT_HAS_TRANSACTIONS") {
    return "لا يمكن تغيير الرصيد الافتتاحي بعد تسجيل معاملات على الحساب.";
  }
  if (error.code === "ACCOUNT_NOT_FOUND") {
    return "لم نتمكن من العثور على الحساب المطلوب.";
  }
  return "تعذر حفظ الحساب. تحقق من البيانات وحاول مرة أخرى.";
}

export default function AccountForm({
  account,
  onSubmit,
  onCancel,
  saving,
  setSaving,
}) {
  const currencyCode =
    account?.currencyCode ?? account?.currency ?? ACCOUNT_CURRENCY;
  const currency = getCurrency(currencyCode);
  const [name, setName] = useState(account?.name || "");
  const [type, setType] = useState(account?.type || ACCOUNT_TYPES.cash);
  const [openingBalance, setOpeningBalance] = useState(
    formatMinorUnits(account?.openingBalanceMinor ?? 0, currencyCode),
  );
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const savingRef = useRef(false);

  async function handleSubmit(event) {
    event.preventDefault();
    if (savingRef.current) {
      return;
    }

    let openingBalanceMinor;
    try {
      openingBalanceMinor = parseDecimalToScaledMinor(
        openingBalance,
        currencyCode,
      );
    } catch (error) {
      if (!(error instanceof RangeError || error instanceof TypeError)) {
        throw error;
      }
      setFieldErrors({
        openingBalance: `أدخل مبلغًا صحيحًا مع ${currency.minorUnitDigits} منازل عشرية كحد أقصى.`,
      });
      setFormError("");
      return;
    }

    let details;
    try {
      details = validateAccountInput({
        name,
        type,
        currencyCode,
        openingBalanceMinor,
      });
    } catch (error) {
      if (error.code !== "INVALID_ACCOUNT") {
        throw error;
      }

      setFieldErrors({
        ...error.fieldErrors,
        openingBalance: error.fieldErrors.openingBalanceMinor,
      });
      setFormError("");
      return;
    }

    setFieldErrors({});
    setFormError("");

    savingRef.current = true;
    setSaving(true);
    try {
      await onSubmit(details);
    } catch (error) {
      if (error.fieldErrors) {
        setFieldErrors({
          ...error.fieldErrors,
          openingBalance: error.fieldErrors.openingBalanceMinor,
        });
      }
      setFormError(getErrorMessage(error));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <form
      className="space-y-5 rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-6"
      onSubmit={handleSubmit}
      noValidate
    >
      <div>
        <h2 className="text-lg font-bold text-foreground">
          {account ? "تعديل الحساب" : "إضافة حساب"}
        </h2>
        <p className="mt-1 text-sm leading-6 text-muted">
          تُحفظ الأرصدة بوحدات العملة الصغرى لتجنب أخطاء الكسور العشرية.
        </p>
      </div>

      {formError ? (
        <p
          className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
          role="alert"
        >
          {formError}
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label
            className="mb-2 block text-sm font-semibold text-foreground"
            htmlFor="account-name"
          >
            اسم الحساب
          </label>
          <input
            autoFocus
            autoComplete="off"
            className="min-h-12 w-full rounded-xl border border-border bg-background px-4 text-foreground outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/20"
            id="account-name"
            maxLength={80}
            onChange={(event) => {
              setName(event.target.value);
              setFieldErrors((current) => ({ ...current, name: undefined }));
            }}
            placeholder="مثال: محفظتي"
            value={name}
            aria-describedby={fieldErrors.name ? "account-name-error" : undefined}
            aria-invalid={Boolean(fieldErrors.name)}
          />
          {fieldErrors.name ? (
            <p className="mt-1 text-sm text-red-700 dark:text-red-300" id="account-name-error">
              {fieldErrors.name}
            </p>
          ) : null}
        </div>

        <div>
          <label
            className="mb-2 block text-sm font-semibold text-foreground"
            htmlFor="account-type"
          >
            نوع الحساب
          </label>
          <select
            className="min-h-12 w-full rounded-xl border border-border bg-background px-4 text-foreground outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/20"
            id="account-type"
            onChange={(event) => setType(event.target.value)}
            value={type}
          >
            {Object.entries(typeLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            className="mb-2 block text-sm font-semibold text-foreground"
            htmlFor="account-currency"
          >
            العملة
          </label>
          <input
            className="min-h-12 w-full rounded-xl border border-border bg-background px-4 text-foreground"
            id="account-currency"
            readOnly
            value={
              currencyCode === "ILS"
                ? `${ACCOUNT_CURRENCY} - شيكل إسرائيلي`
                : currencyCode
            }
          />
        </div>

        <div className="sm:col-span-2">
          <label
            className="mb-2 block text-sm font-semibold text-foreground"
            htmlFor="account-opening-balance"
          >
            الرصيد الافتتاحي
          </label>
          <div className="relative">
            <input
              className="min-h-12 w-full rounded-xl border border-border bg-background px-4 pe-16 text-start text-foreground outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/20"
              dir="ltr"
              id="account-opening-balance"
              inputMode="decimal"
              onChange={(event) => {
                setOpeningBalance(event.target.value);
                setFieldErrors((current) => ({
                  ...current,
                  openingBalance: undefined,
                }));
              }}
              placeholder={
                currency.minorUnitDigits === 0
                  ? "0"
                  : `0.${"0".repeat(currency.minorUnitDigits)}`
              }
              value={openingBalance}
              aria-describedby={
                fieldErrors.openingBalance
                  ? "account-opening-balance-error"
                  : "account-opening-balance-help"
              }
              aria-invalid={Boolean(fieldErrors.openingBalance)}
            />
            <span className="pointer-events-none absolute inset-y-0 end-4 flex items-center text-sm text-muted">
              {currencyCode === "ILS" ? "₪" : currencyCode}
            </span>
          </div>
          {fieldErrors.openingBalance ? (
            <p
              className="mt-1 text-sm text-red-700 dark:text-red-300"
              id="account-opening-balance-error"
            >
              {fieldErrors.openingBalance}
            </p>
          ) : (
            <p className="mt-1 text-xs leading-5 text-muted" id="account-opening-balance-help">
              يمكن إدخال رصيد سالب بالعملة المحددة.
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <button
          className="min-h-11 rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-background transition hover:bg-brand-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60"
          disabled={saving}
          type="submit"
        >
          {saving ? "جارٍ الحفظ..." : account ? "حفظ التعديلات" : "إنشاء الحساب"}
        </button>
        <button
          className="min-h-11 rounded-xl border border-border px-5 py-2.5 text-sm font-semibold text-foreground transition hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-60"
          disabled={saving}
          onClick={onCancel}
          type="button"
        >
          إلغاء
        </button>
      </div>
    </form>
  );
}
