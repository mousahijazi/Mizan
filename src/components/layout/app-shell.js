import Link from "next/link";
import Navigation from "./navigation";

function Brand() {
  return (
    <Link
      href="/"
      className="inline-flex items-center gap-3 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-brand"
      aria-label="ميزان - الصفحة الرئيسية"
    >
      <span className="grid size-11 place-items-center rounded-2xl bg-brand text-lg font-bold text-background">
        م
      </span>
      <span className="flex flex-col">
        <span className="text-lg font-bold tracking-tight text-foreground">
          ميزان
        </span>
        <span className="text-xs text-muted">إدارة مالية شخصية</span>
      </span>
    </Link>
  );
}

export default function AppShell({ children }) {
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <div className="flex min-h-dvh flex-col lg:flex-row">
        <aside className="sticky top-0 z-30 hidden h-dvh w-64 shrink-0 flex-col border-e border-border bg-surface lg:flex">
          <div className="px-6 py-7">
            <Brand />
          </div>
          <div className="mx-5 rounded-2xl border border-border bg-background px-4 py-4">
            <p className="text-sm font-semibold">مساحتك المالية</p>
            <p className="mt-1 text-xs leading-5 text-muted">
              مساحة شخصية مرتبة وواضحة.
            </p>
          </div>
          <Navigation placement="desktop" />
          <p className="mt-auto px-6 py-5 text-xs text-muted">
            ميزان · أساس قيد التطوير
          </p>
        </aside>

        <div className="flex min-h-dvh min-w-0 flex-1 flex-col">
          <header className="border-b border-border bg-surface px-4 py-4 sm:px-6 lg:hidden">
            <Brand />
          </header>
          <div className="hidden border-b border-border bg-surface px-4 md:block md:px-6 lg:hidden">
            <Navigation placement="tablet" />
          </div>
          <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-28 pt-7 sm:px-6 sm:pt-9 md:pb-10 lg:px-10 lg:py-10">
            {children}
          </main>
        </div>
      </div>
      <Navigation placement="mobile" />
    </div>
  );
}
