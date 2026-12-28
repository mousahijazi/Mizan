"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import PartyForm from "./party-form";
import {
  archiveExternalParty,
  createExternalParty,
  listExternalParties,
  restoreExternalParty,
  updateExternalParty,
} from "@/services/external-parties-service";

export default function PartiesWorkspace() {
  const [parties, setParties] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [filter, setFilter] = useState("active");
  const [search, setSearch] = useState("");
  const [formMode, setFormMode] = useState(null);
  const [pendingId, setPendingId] = useState(null);
  const [notice, setNotice] = useState(null);

  const refresh = useCallback(async (showLoading = false) => {
    if (showLoading) {
      setLoading(true);
    }
    setLoadError(false);
    try {
      setParties(await listExternalParties({ includeArchived: true }));
    } catch (error) {
      console.error("Unable to load MIZAN external parties.", error);
      setLoadError(true);
    } finally {
      if (showLoading) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    listExternalParties({ includeArchived: true })
      .then((loadedParties) => {
        if (active) {
          setParties(loadedParties);
        }
      })
      .catch((error) => {
        console.error("Unable to load MIZAN external parties.", error);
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

  const visibleParties = parties.filter((party) => {
    const matchesStatus =
      filter === "archived" ? party.isArchived : !party.isArchived;
    const matchesSearch = party.name
      .toLocaleLowerCase("ar")
      .includes(search.trim().toLocaleLowerCase("ar"));
    return matchesStatus && matchesSearch;
  });
  const activeCount = parties.filter((party) => !party.isArchived).length;
  const archivedCount = parties.length - activeCount;

  async function handleSave(details) {
    if (formMode?.kind === "edit") {
      await updateExternalParty(formMode.party.id, details);
      setNotice({ type: "success", text: "تم تحديث بيانات الطرف." });
    } else {
      await createExternalParty(details);
      setNotice({ type: "success", text: "تمت إضافة الطرف." });
    }
    setFormMode(null);
    await refresh();
  }

  async function handleArchive(party) {
    setPendingId(party.id);
    setNotice(null);
    try {
      if (party.isArchived) {
        await restoreExternalParty(party.id);
        setNotice({ type: "success", text: "تمت استعادة الطرف." });
      } else {
        await archiveExternalParty(party.id);
        setNotice({
          type: "success",
          text: "تمت أرشفة الطرف؛ تبقى معاملاته وسجلاته محفوظة.",
        });
      }
      await refresh();
    } catch (error) {
      console.error("Unable to change MIZAN external party status.", error);
      setNotice({ type: "error", text: "تعذر تحديث حالة الطرف." });
    } finally {
      setPendingId(null);
    }
  }

  return (
    <section className="space-y-6" aria-label="إدارة الأطراف الخارجية">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-muted">
          {activeCount} نشط · {archivedCount} مؤرشف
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
          إضافة طرف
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
        <PartyForm
          key={
            formMode.kind === "edit" ? formMode.party.id : "new-external-party"
          }
          onCancel={() => setFormMode(null)}
          onSubmit={handleSave}
          party={formMode.kind === "edit" ? formMode.party : null}
        />
      ) : null}

      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div>
          <label className="sr-only" htmlFor="party-search">
            البحث عن طرف خارجي
          </label>
          <input
            className="min-h-12 w-full rounded-xl border border-border bg-surface px-4 text-foreground outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
            id="party-search"
            onChange={(event) => setSearch(event.target.value)}
            placeholder="ابحث باسم الشخص أو الجهة"
            type="search"
            value={search}
          />
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="تصفية الأطراف">
          <button
            aria-pressed={filter === "active"}
            className={`min-h-11 rounded-full px-4 text-sm font-semibold ${
              filter === "active"
                ? "bg-brand text-background"
                : "border border-border bg-surface text-foreground"
            }`}
            onClick={() => setFilter("active")}
            type="button"
          >
            النشطة ({activeCount})
          </button>
          <button
            aria-pressed={filter === "archived"}
            className={`min-h-11 rounded-full px-4 text-sm font-semibold ${
              filter === "archived"
                ? "bg-brand text-background"
                : "border border-border bg-surface text-foreground"
            }`}
            onClick={() => setFilter("archived")}
            type="button"
          >
            المؤرشفة ({archivedCount})
          </button>
        </div>
      </div>

      {loading ? (
        <p
          className="rounded-2xl border border-border bg-surface p-6 text-sm text-muted"
          role="status"
        >
          جارٍ تحميل الأطراف...
        </p>
      ) : loadError ? (
        <div
          className="rounded-2xl border border-red-300 bg-red-50 p-6 dark:border-red-900 dark:bg-red-950"
          role="alert"
        >
          <p className="text-sm text-red-800 dark:text-red-200">
            تعذر تحميل الأطراف من قاعدة البيانات المحلية.
          </p>
          <button
            className="mt-3 min-h-10 rounded-lg border border-red-300 px-4 text-sm font-semibold text-red-800 dark:border-red-800 dark:text-red-200"
            onClick={() => refresh(true)}
            type="button"
          >
            إعادة المحاولة
          </button>
        </div>
      ) : visibleParties.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface p-8 text-center">
          <h2 className="text-lg font-bold">
            {search
              ? "لا توجد نتائج مطابقة"
              : filter === "active"
                ? "لا يوجد أطراف خارجية بعد"
                : "لا توجد أطراف مؤرشفة"}
          </h2>
          <p className="mt-2 text-sm leading-6 text-muted">
            يمكنك تسجيل دخل أو مصروف دون ربطه بطرف خارجي، وإضافة الأطراف عند
            الحاجة فقط.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {visibleParties.map((party) => (
            <article
              className="rounded-2xl border border-border bg-surface p-5 shadow-sm"
              key={party.id}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="break-words text-lg font-bold">{party.name}</h2>
                    <span className="rounded-full bg-background px-3 py-1 text-xs text-muted">
                      {party.isArchived ? "مؤرشف" : "نشط"}
                    </span>
                  </div>
                  <p className="mt-2 text-sm text-muted">
                    {party.paymentMethodCount} طريقة دفع نشطة
                  </p>
                </div>
                <Link
                  className="min-h-10 rounded-lg border border-border px-3 py-2 text-sm font-semibold text-foreground hover:bg-background"
                  href={`/parties/${party.id}`}
                >
                  التفاصيل
                </Link>
              </div>
              {party.notes ? (
                <p className="mt-3 line-clamp-2 text-sm leading-6 text-muted">
                  {party.notes}
                </p>
              ) : null}
              <div className="mt-5 flex flex-wrap gap-2 border-t border-border pt-4">
                <button
                  className="min-h-10 rounded-lg border border-border px-3 text-sm font-medium hover:bg-background disabled:opacity-50"
                  disabled={Boolean(pendingId)}
                  onClick={() => {
                    setNotice(null);
                    setFormMode({ kind: "edit", party });
                  }}
                  type="button"
                >
                  تعديل
                </button>
                <button
                  className="min-h-10 rounded-lg border border-border px-3 text-sm font-medium hover:bg-background disabled:opacity-50"
                  disabled={Boolean(pendingId)}
                  onClick={() => handleArchive(party)}
                  type="button"
                >
                  {pendingId === party.id
                    ? "جارٍ التحديث..."
                    : party.isArchived
                      ? "استعادة"
                      : "أرشفة"}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
