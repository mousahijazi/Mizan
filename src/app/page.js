import Link from "next/link";
import PageHeading from "@/components/common/page-heading";

export default function HomePage() {
  return (
    <>
      <PageHeading
        eyebrow="أهلًا بك في ميزان"
        title="إدارة مالية أوضح، خطوة بخطوة"
        description="واجهة عربية بسيطة تشكّل نقطة البداية لبناء مساحتك المالية الشخصية."
      />
      <section className="rounded-3xl border border-border bg-surface p-6 shadow-sm sm:p-8">
        <span className="inline-flex rounded-full bg-brand-soft px-3 py-1 text-xs font-semibold text-brand-strong">
          أساس التطبيق جاهز
        </span>
        <h2 className="mt-4 text-lg font-bold text-foreground sm:text-xl">
          نبدأ من بنية واضحة
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-7 text-muted">
          هذه شاشة تأسيسية فقط؛ لا تعرض أرقامًا أو بيانات مالية تجريبية. يمكن
          استكشاف أقسام التطبيق من قائمة التنقل.
        </p>
        <Link
          href="/accounts"
          className="mt-6 inline-flex min-h-11 items-center justify-center rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-background transition-colors hover:bg-brand-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
        >
          استكشاف الأقسام
        </Link>
      </section>
    </>
  );
}
