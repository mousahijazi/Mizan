"use client";

import { useState } from "react";

const fieldClassName =
  "min-h-12 w-full rounded-xl border border-border bg-background px-4 text-foreground outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/20";

export default function PartyForm({ party, onSubmit, onCancel }) {
  const [name, setName] = useState(party?.name || "");
  const [notes, setNotes] = useState(party?.notes || "");
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setSaving(true);
    setFormError("");
    setFieldErrors({});

    try {
      await onSubmit({ name, notes });
    } catch (error) {
      setFieldErrors(error.fieldErrors || {});
      setFormError(
        error.code === "PARTY_NOT_FOUND"
          ? "تعذر العثور على الطرف المطلوب."
          : "تعذر حفظ الطرف. راجع البيانات وحاول مرة أخرى.",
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
      <h2 className="text-lg font-bold text-foreground">
        {party ? "تعديل الطرف الخارجي" : "إضافة طرف خارجي"}
      </h2>
      {formError ? (
        <p
          className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
          role="alert"
        >
          {formError}
        </p>
      ) : null}
      <div>
        <label className="mb-2 block text-sm font-semibold" htmlFor="party-name">
          اسم الشخص أو الجهة
        </label>
        <input
          autoFocus
          className={fieldClassName}
          id="party-name"
          maxLength={100}
          onChange={(event) => setName(event.target.value)}
          required
          value={name}
          aria-invalid={Boolean(fieldErrors.name)}
          aria-describedby={fieldErrors.name ? "party-name-error" : undefined}
        />
        {fieldErrors.name ? (
          <p className="mt-1 text-sm text-red-700 dark:text-red-300" id="party-name-error">
            {fieldErrors.name}
          </p>
        ) : null}
      </div>
      <div>
        <label className="mb-2 block text-sm font-semibold" htmlFor="party-notes">
          ملاحظات اختيارية
        </label>
        <textarea
          className={`${fieldClassName} min-h-24 py-3`}
          id="party-notes"
          maxLength={500}
          onChange={(event) => setNotes(event.target.value)}
          value={notes}
        />
        {fieldErrors.notes ? (
          <p className="mt-1 text-sm text-red-700 dark:text-red-300">
            {fieldErrors.notes}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-3">
        <button
          className="min-h-11 rounded-xl bg-brand px-5 text-sm font-semibold text-background hover:bg-brand-strong disabled:opacity-60"
          disabled={saving}
          type="submit"
        >
          {saving ? "جارٍ الحفظ..." : party ? "حفظ التعديلات" : "إنشاء الطرف"}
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
