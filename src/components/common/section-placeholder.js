import PageHeading from "./page-heading";

export default function SectionPlaceholder({ title, description }) {
  return (
    <>
      <PageHeading title={title} description={description} />
      <section
        aria-label={`مقدمة ${title}`}
        className="rounded-3xl border border-border bg-surface p-6 shadow-sm sm:p-8"
      >
        <span className="inline-flex rounded-full bg-brand-soft px-3 py-1 text-xs font-semibold text-brand-strong">
          هيكل تأسيسي
        </span>
        <p className="mt-4 max-w-2xl text-sm leading-7 text-muted">
          هذه الصفحة مخصصة للتنقل والبنية فقط. ستُضاف الوظائف والبيانات في مراحل
          التطوير اللاحقة.
        </p>
      </section>
    </>
  );
}
