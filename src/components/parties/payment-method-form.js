"use client";

import { useState } from "react";
import { PAYMENT_METHOD_TYPES } from "@/services/external-parties-service";

const fieldClassName =
  "min-h-12 w-full rounded-xl border border-border bg-background px-4 text-foreground outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/20";

const paymentTypeLabels = {
  [PAYMENT_METHOD_TYPES.bankAccount]: "حساب بنكي",
  [PAYMENT_METHOD_TYPES.mobileWallet]: "محفظة هاتف",
  [PAYMENT_METHOD_TYPES.other]: "أخرى",
};

export default function PaymentMethodForm({ method, onSubmit, onCancel }) {
  const [label, setLabel] = useState(method?.label || "");
  const [type, setType] = useState(
    method?.type || PAYMENT_METHOD_TYPES.mobileWallet,
  );
  const [identifier, setIdentifier] = useState(method?.identifier || "");
  const [notes, setNotes] = useState(method?.notes || "");
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const requiresIdentifier = [
    PAYMENT_METHOD_TYPES.bankAccount,
    PAYMENT_METHOD_TYPES.mobileWallet,
  ].includes(type);

  async function handleSubmit(event) {
    event.preventDefault();
    setSaving(true);
    setFormError("");
    setFieldErrors({});

    try {
      await onSubmit({ label, type, identifier, notes });
    } catch (error) {
      setFieldErrors(error.fieldErrors || {});
      setFormError(
        error.code === "PARTY_ARCHIVED"
          ? "استعد الطرف قبل إضافة طريقة دفع."
          : "تعذر حفظ طريقة الدفع. راجع البيانات وحاول مرة أخرى.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="space-y-4 rounded-2xl border border-border bg-surface p-5 sm:p-6"
      noValidate
      onSubmit={handleSubmit}
    >
      <h3 className="text-lg font-bold text-foreground">
        {method ? "تعديل طريقة الدفع" : "إضافة طريقة دفع"}
      </h3>
      {formError ? (
        <p
          className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
          role="alert"
        >
          {formError}
        </p>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="mb-2 block text-sm font-semibold" htmlFor="method-label">
            الاسم أو الوصف
          </label>
          <input
            autoFocus
            className={fieldClassName}
            id="method-label"
            maxLength={60}
            onChange={(event) => setLabel(event.target.value)}
            required
            value={label}
            aria-invalid={Boolean(fieldErrors.label)}
          />
          {fieldErrors.label ? (
            <p className="mt-1 text-sm text-red-700 dark:text-red-300">
              {fieldErrors.label}
            </p>
          ) : null}
        </div>
        <div>
          <label className="mb-2 block text-sm font-semibold" htmlFor="method-type">
            النوع
          </label>
          <select
            className={fieldClassName}
            id="method-type"
            onChange={(event) => setType(event.target.value)}
            value={type}
          >
            {Object.entries(paymentTypeLabels).map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <label
            className="mb-2 block text-sm font-semibold"
            htmlFor="method-identifier"
          >
            رقم الحساب أو الهاتف {requiresIdentifier ? "" : "(اختياري)"}
          </label>
          <input
            className={`${fieldClassName} text-start`}
            dir="ltr"
            id="method-identifier"
            maxLength={100}
            onChange={(event) => setIdentifier(event.target.value)}
            required={requiresIdentifier}
            value={identifier}
            aria-invalid={Boolean(fieldErrors.identifier)}
          />
          {fieldErrors.identifier ? (
            <p className="mt-1 text-sm text-red-700 dark:text-red-300">
              {fieldErrors.identifier}
            </p>
          ) : (
            <p className="mt-1 text-xs leading-5 text-muted">
              لا يوجد اتصال أو تحقق مصرفي؛ تُحفظ البيانات محليًا فقط.
            </p>
          )}
        </div>
        <div className="sm:col-span-2">
          <label
            className="mb-2 block text-sm font-semibold"
            htmlFor="method-notes"
          >
            ملاحظات اختيارية
          </label>
          <textarea
            className={`${fieldClassName} min-h-20 py-3`}
            id="method-notes"
            maxLength={300}
            onChange={(event) => setNotes(event.target.value)}
            value={notes}
          />
        </div>
      </div>
      <div className="flex flex-wrap gap-3">
        <button
          className="min-h-11 rounded-xl bg-brand px-5 text-sm font-semibold text-background hover:bg-brand-strong disabled:opacity-60"
          disabled={saving}
          type="submit"
        >
          {saving ? "جارٍ الحفظ..." : method ? "حفظ التعديلات" : "حفظ الطريقة"}
        </button>
        <button
          className="min-h-11 rounded-xl border border-border px-5 text-sm font-semibold text-foreground hover:bg-background disabled:opacity-60"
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
