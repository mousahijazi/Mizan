"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  getExternalParty,
  listExternalParties,
} from "@/services/external-parties-service";
import { listAccounts } from "@/services/accounts-service";
import { TRANSACTION_TYPES } from "@/services/transactions-service";
import { formatAgorotForInput, parseIlsToAgorot } from "@/utils/money";

const fieldClassName =
  "min-h-12 w-full rounded-xl border border-border bg-background px-4 text-foreground outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/20";

const operationTypes = [
  { value: TRANSACTION_TYPES.expense, label: "مصروف / أموال خارجة" },
  { value: TRANSACTION_TYPES.income, label: "دخل / أموال داخلة" },
  { value: TRANSACTION_TYPES.transfer, label: "تحويل بين حساباتي" },
];

function getToday() {
  const date = new Date();
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

export default function TransactionForm({ transaction, onSubmit, onCancel }) {
  const [type, setType] = useState(
    transaction?.type || TRANSACTION_TYPES.expense,
  );
  const [amount, setAmount] = useState(
    transaction ? formatAgorotForInput(transaction.amountMinor) : "",
  );
  const [accountId, setAccountId] = useState(transaction?.accountId || "");
  const [destinationAccountId, setDestinationAccountId] = useState(
    transaction?.destinationAccountId || "",
  );
  const [date, setDate] = useState(transaction?.date || getToday());
  const [description, setDescription] = useState(
    transaction?.description || "",
  );
  const [associationMode, setAssociationMode] = useState(
    transaction?.externalPartyId ? "party" : "free",
  );
  const [externalPartyId, setExternalPartyId] = useState(
    transaction?.externalPartyId || "",
  );
  const [externalPaymentMethodId, setExternalPaymentMethodId] = useState(
    transaction?.externalPaymentMethodId || "",
  );
  const [accounts, setAccounts] = useState([]);
  const [parties, setParties] = useState([]);
  const [methods, setMethods] = useState([]);
  const [methodsPartyId, setMethodsPartyId] = useState(null);
  const [loadingReferences, setLoadingReferences] = useState(true);
  const [referenceError, setReferenceError] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      listAccounts(),
      listExternalParties({ includeArchived: true }),
    ])
      .then(([loadedAccounts, loadedParties]) => {
        if (active) {
          setAccounts(loadedAccounts);
          setParties(loadedParties);
          setAccountId((current) => {
            if (current) {
              return current;
            }
            return loadedAccounts.find((account) => !account.isArchived)?.id || "";
          });
        }
      })
      .catch((error) => {
        console.error("Unable to load references for a MIZAN transaction.", error);
        if (active) {
          setReferenceError(true);
        }
      })
      .finally(() => {
        if (active) {
          setLoadingReferences(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    if (!externalPartyId) {
      return () => {
        active = false;
      };
    }

    getExternalParty(externalPartyId)
      .then((party) => {
        if (active) {
          setMethods(party.paymentMethods);
          setMethodsPartyId(externalPartyId);
        }
      })
      .catch((error) => {
        console.error("Unable to load external payment methods.", error);
        if (active) {
          setReferenceError(true);
        }
      });

    return () => {
      active = false;
    };
  }, [externalPartyId]);

  async function handleSubmit(event) {
    event.preventDefault();
    if (savingRef.current) {
      return;
    }

    if (
      type !== TRANSACTION_TYPES.transfer &&
      associationMode === "party" &&
      !externalPartyId
    ) {
      setFieldErrors({
        externalPartyId: "اختر طرفًا أو غيّر الاختيار إلى عملية حرة.",
      });
      setFormError("");
      return;
    }

    let amountMinor;
    try {
      amountMinor = parseIlsToAgorot(amount);
    } catch (error) {
      if (!(error instanceof RangeError || error instanceof TypeError)) {
        throw error;
      }
      setFieldErrors({ amountMinor: "أدخل مبلغًا صحيحًا بمنزلتين عشريتين كحد أقصى." });
      setFormError("");
      return;
    }

    const details = {
      type,
      amountMinor,
      accountId,
      ...(type === TRANSACTION_TYPES.transfer ? { destinationAccountId } : {}),
      date,
      description,
      externalPartyId:
        type !== TRANSACTION_TYPES.transfer && associationMode === "party"
          ? externalPartyId
          : null,
      externalPaymentMethodId:
        type !== TRANSACTION_TYPES.transfer && associationMode === "party"
          ? externalPaymentMethodId
          : null,
    };

    setFieldErrors({});
    setFormError("");
    savingRef.current = true;
    setSaving(true);
    try {
      await onSubmit(details);
    } catch (error) {
      setFieldErrors(error.fieldErrors || {});
      setFormError(
        error.code === "ACCOUNT_ARCHIVED"
          ? "اختر حسابًا نشطًا للعملية الجديدة."
          : error.code === "PARTY_ARCHIVED"
            ? "اختر طرفًا نشطًا للعملية الجديدة."
            : error.code === "PAYMENT_METHOD_PARTY_MISMATCH"
              ? "طريقة الدفع لا تتبع الطرف المحدد."
              : "تعذر حفظ العملية. راجع البيانات وحاول مرة أخرى.",
      );
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const selectableAccounts = accounts.filter(
    (account) =>
      !account.isArchived ||
      account.id === accountId ||
      account.id === destinationAccountId,
  );
  const selectableMethods = (methodsPartyId === externalPartyId ? methods : []).filter(
    (method) =>
      !method.isArchived || method.id === transaction?.externalPaymentMethodId,
  );

  return (
    <form
      className="space-y-5 rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-6"
      noValidate
      onSubmit={handleSubmit}
    >
      <div>
        <h2 className="text-lg font-bold">
          {transaction ? "تعديل العملية المالية" : "تسجيل عملية مالية"}
        </h2>
        <p className="mt-1 text-sm leading-6 text-muted">
          تُحفظ القيم بوحدة الأغورات الصحيحة. التسجيل محلي ولا ينفّذ دفعة أو تحويلًا فعليًا.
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
      {referenceError ? (
        <p
          className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
          role="alert"
        >
          تعذر تحميل الحسابات أو الأطراف. أعد فتح النموذج وحاول مرة أخرى.
        </p>
      ) : null}
      {loadingReferences ? (
        <p className="text-sm text-muted" role="status">
          جارٍ تحميل الحسابات والأطراف...
        </p>
      ) : null}

      <fieldset>
        <legend className="mb-2 text-sm font-semibold">نوع العملية</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {operationTypes.map((option) => (
            <button
              aria-pressed={type === option.value}
              className={`min-h-12 rounded-xl border px-3 text-sm font-semibold transition ${
                type === option.value
                  ? "border-brand bg-brand-soft text-brand-strong"
                  : "border-border bg-background text-foreground hover:bg-surface"
              }`}
              key={option.value}
              onClick={() => {
                setType(option.value);
                if (option.value === TRANSACTION_TYPES.transfer) {
                  setAssociationMode("free");
                  setExternalPartyId("");
                  setExternalPaymentMethodId("");
                }
              }}
              type="button"
            >
              {option.label}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="mb-2 block text-sm font-semibold" htmlFor="transaction-amount">
            المبلغ (شيكل)
          </label>
          <div className="relative">
            <input
              autoFocus
              className={`${fieldClassName} pe-14 text-start`}
              dir="ltr"
              id="transaction-amount"
              inputMode="decimal"
              onChange={(event) => setAmount(event.target.value)}
              placeholder="0.00"
              required
              value={amount}
              aria-invalid={Boolean(fieldErrors.amountMinor)}
            />
            <span className="pointer-events-none absolute inset-y-0 end-4 flex items-center text-sm text-muted">
              ₪
            </span>
          </div>
          {fieldErrors.amountMinor ? (
            <p className="mt-1 text-sm text-red-700 dark:text-red-300">
              {fieldErrors.amountMinor}
            </p>
          ) : null}
        </div>
        <div>
          <label className="mb-2 block text-sm font-semibold" htmlFor="transaction-date">
            التاريخ
          </label>
          <input
            className={fieldClassName}
            id="transaction-date"
            onChange={(event) => setDate(event.target.value)}
            required
            type="date"
            value={date}
            aria-invalid={Boolean(fieldErrors.date)}
          />
          {fieldErrors.date ? (
            <p className="mt-1 text-sm text-red-700 dark:text-red-300">
              {fieldErrors.date}
            </p>
          ) : null}
        </div>
        <div>
          <label className="mb-2 block text-sm font-semibold" htmlFor="transaction-account">
            {type === TRANSACTION_TYPES.income
              ? "الحساب المستقبِل"
              : type === TRANSACTION_TYPES.transfer
                ? "من الحساب"
                : "الحساب المصدر"}
          </label>
          <select
            className={fieldClassName}
            id="transaction-account"
            onChange={(event) => setAccountId(event.target.value)}
            required
            value={accountId}
            aria-invalid={Boolean(fieldErrors.accountId)}
          >
            <option value="">اختر حسابًا</option>
            {selectableAccounts.map((account) => (
              <option
                disabled={
                  account.isArchived && account.id !== transaction?.accountId
                }
                key={account.id}
                value={account.id}
              >
                {account.name}
                {account.isArchived ? " (مؤرشف)" : ""}
              </option>
            ))}
          </select>
          {fieldErrors.accountId ? (
            <p className="mt-1 text-sm text-red-700 dark:text-red-300">
              {fieldErrors.accountId}
            </p>
          ) : null}
        </div>
        {type === TRANSACTION_TYPES.transfer ? (
          <div>
            <label
              className="mb-2 block text-sm font-semibold"
              htmlFor="transaction-destination"
            >
              إلى الحساب
            </label>
            <select
              className={fieldClassName}
              id="transaction-destination"
              onChange={(event) => setDestinationAccountId(event.target.value)}
              required
              value={destinationAccountId}
              aria-invalid={Boolean(fieldErrors.destinationAccountId)}
            >
              <option value="">اختر حسابًا مختلفًا</option>
              {selectableAccounts
                .filter((account) => account.id !== accountId)
                .map((account) => (
                  <option
                    disabled={
                      account.isArchived &&
                      account.id !== transaction?.destinationAccountId
                    }
                    key={account.id}
                    value={account.id}
                  >
                    {account.name}
                    {account.isArchived ? " (مؤرشف)" : ""}
                  </option>
                ))}
            </select>
            {fieldErrors.destinationAccountId ? (
              <p className="mt-1 text-sm text-red-700 dark:text-red-300">
                {fieldErrors.destinationAccountId}
              </p>
            ) : null}
          </div>
        ) : null}
        {type === TRANSACTION_TYPES.transfer ? (
          <p className="sm:col-span-2 text-xs leading-5 text-muted">
            هذا سجل محلي ولا ينفّذ تحويلًا فعليًا. لا تُطبّق قاعدة رصيد أدنى؛
            قد يصبح الرصيد سالبًا لعدم وجود إعداد سياسة سحب لكل حساب.
          </p>
        ) : null}
        {type !== TRANSACTION_TYPES.transfer ? (
          <fieldset className="sm:col-span-2">
            <legend className="mb-2 text-sm font-semibold">
              ارتباط العملية بطرف خارجي
            </legend>
            <div className="flex flex-wrap gap-2">
              <label className="flex min-h-11 items-center gap-2 rounded-xl border border-border px-4 text-sm">
                <input
                  checked={associationMode === "free"}
                  name="transaction-association"
                  onChange={() => {
                    setAssociationMode("free");
                    setExternalPartyId("");
                    setExternalPaymentMethodId("");
                  }}
                  type="radio"
                  value="free"
                />
                عملية حرة دون طرف
              </label>
              <label className="flex min-h-11 items-center gap-2 rounded-xl border border-border px-4 text-sm">
                <input
                  checked={associationMode === "party"}
                  name="transaction-association"
                  onChange={() => setAssociationMode("party")}
                  type="radio"
                  value="party"
                />
                مرتبطة بطرف خارجي
              </label>
            </div>
            {associationMode === "party" ? (
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    className="mb-2 block text-sm font-semibold"
                    htmlFor="transaction-party"
                  >
                    {type === TRANSACTION_TYPES.income
                      ? "من أرسل المبلغ؟"
                      : "لمن دُفع المبلغ؟"}
                  </label>
                  <select
                    className={fieldClassName}
                    id="transaction-party"
                    onChange={(event) => {
                      setExternalPartyId(event.target.value);
                      setExternalPaymentMethodId("");
                    }}
                    required
                    value={externalPartyId}
                    aria-invalid={Boolean(fieldErrors.externalPartyId)}
                  >
                    <option value="">اختر طرفًا</option>
                    {parties.map((party) => (
                      <option
                        disabled={
                          party.isArchived &&
                          party.id !== transaction?.externalPartyId
                        }
                        key={party.id}
                        value={party.id}
                      >
                        {party.name}
                        {party.isArchived ? " (مؤرشف)" : ""}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.externalPartyId ? (
                    <p className="mt-1 text-sm text-red-700 dark:text-red-300">
                      {fieldErrors.externalPartyId}
                    </p>
                  ) : null}
                  <Link
                    className="mt-2 inline-flex text-xs font-semibold text-brand hover:underline"
                    href="/parties"
                  >
                    إدارة الأطراف وطرق الدفع
                  </Link>
                </div>
                <div>
                  <label
                    className="mb-2 block text-sm font-semibold"
                    htmlFor="transaction-payment-method"
                  >
                    طريقة الدفع (اختيارية)
                  </label>
                  <select
                    className={fieldClassName}
                    disabled={!externalPartyId}
                    id="transaction-payment-method"
                    onChange={(event) =>
                      setExternalPaymentMethodId(event.target.value)
                    }
                    value={externalPaymentMethodId}
                    aria-invalid={Boolean(fieldErrors.externalPaymentMethodId)}
                  >
                    <option value="">دون تحديد طريقة</option>
                    {selectableMethods.map((method) => (
                      <option
                        disabled={
                          method.isArchived &&
                          method.id !== transaction?.externalPaymentMethodId
                        }
                        key={method.id}
                        value={method.id}
                      >
                        {method.label}
                        {method.isArchived ? " (مؤرشفة)" : ""}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.externalPaymentMethodId ? (
                    <p className="mt-1 text-sm text-red-700 dark:text-red-300">
                      {fieldErrors.externalPaymentMethodId}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}
          </fieldset>
        ) : null}
        <div className="sm:col-span-2">
          <label
            className="mb-2 block text-sm font-semibold"
            htmlFor="transaction-description"
          >
            ملاحظات أو وصف (اختياري)
          </label>
          <textarea
            className={`${fieldClassName} min-h-24 py-3`}
            id="transaction-description"
            maxLength={500}
            onChange={(event) => setDescription(event.target.value)}
            value={description}
          />
          {fieldErrors.description ? (
            <p className="mt-1 text-sm text-red-700 dark:text-red-300">
              {fieldErrors.description}
            </p>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <button
          className="min-h-11 rounded-xl bg-brand px-5 text-sm font-semibold text-background hover:bg-brand-strong disabled:opacity-60"
          disabled={saving || loadingReferences || referenceError}
          type="submit"
        >
          {saving ? "جارٍ الحفظ..." : transaction ? "حفظ التعديلات" : "تسجيل العملية"}
        </button>
        <button
          className="min-h-11 rounded-xl border border-border px-5 text-sm font-semibold hover:bg-background disabled:opacity-60"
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
