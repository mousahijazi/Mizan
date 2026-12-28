"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const items = [
  { href: "/", label: "الرئيسية", icon: "home" },
  { href: "/accounts", label: "الحسابات", icon: "wallet" },
  { href: "/transactions", label: "المعاملات", icon: "activity" },
  { href: "/parties", label: "الأطراف", icon: "people" },
  { href: "/bills", label: "الفواتير", icon: "receipt" },
  { href: "/reports", label: "التقارير", icon: "chart" },
  { href: "/settings", label: "الإعدادات", icon: "settings" },
];

const iconPaths = {
  home: (
    <>
      <path d="m3 10 9-7 9 7" />
      <path d="M5 9v11h14V9M9 20v-6h6v6" />
    </>
  ),
  wallet: (
    <>
      <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4H20v16H6a3 3 0 0 1-3-3V6.5Z" />
      <path d="M3 8h17M15 13h5M7 4v4" />
      <path d="M16 13h.01" />
    </>
  ),
  activity: (
    <>
      <path d="M3 12h4l3-8 4 16 3-8h4" />
    </>
  ),
  people: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
    </>
  ),
  receipt: (
    <>
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z" />
      <path d="M9 8h6M9 12h6M9 16h3" />
    </>
  ),
  chart: (
    <>
      <path d="M4 19V5M4 19h17" />
      <path d="m7 15 4-4 3 2 6-7" />
    </>
  ),
  settings: (
    <>
      <path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z" />
      <path d="m19.4 15 .1.1 1.1.9-1.6 2.8-1.4-.6a7.8 7.8 0 0 1-1.5.9l-.2 1.5h-3.2l-.2-1.5a7.8 7.8 0 0 1-1.5-.9l-1.4.6L8 16l1.1-.9a7.7 7.7 0 0 1 0-1.8L8 12.4l1.6-2.8 1.4.6a7.8 7.8 0 0 1 1.5-.9l.2-1.5h3.2l.2 1.5a7.8 7.8 0 0 1 1.5.9l1.4-.6 1.6 2.8-1.1.9a7.7 7.7 0 0 1-.1 1.7Z" />
    </>
  ),
};

function NavigationLink({ item, pathname, placement }) {
  const active =
    pathname === item.href ||
    (item.href !== "/" && pathname.startsWith(`${item.href}/`));
  const placementClasses = {
    desktop: "gap-3 px-3 py-3 text-sm",
    tablet: "min-h-11 shrink-0 gap-2 whitespace-nowrap px-3 py-2 text-sm",
    mobile: "min-h-12 min-w-0 flex-col justify-center gap-1 px-1 py-2 text-[10px]",
  };

  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={`flex items-center rounded-xl outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand ${placementClasses[placement]} ${
        active
          ? "bg-brand-soft font-semibold text-brand-strong"
          : "text-muted hover:bg-background hover:text-foreground"
      }`}
    >
      <svg
        aria-hidden="true"
        className="size-5 shrink-0"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.7"
        viewBox="0 0 24 24"
      >
        {iconPaths[item.icon]}
      </svg>
      <span className={placement === "mobile" ? "max-w-full truncate" : undefined}>
        {item.label}
      </span>
    </Link>
  );
}

export default function Navigation({ placement }) {
  const pathname = usePathname() || "/";

  if (placement === "desktop") {
    return (
      <nav
        aria-label="التنقل الرئيسي"
        className="hidden flex-col gap-1 px-3 py-5 lg:flex"
      >
        {items.map((item) => (
          <NavigationLink
            key={item.href}
            item={item}
            pathname={pathname}
            placement="desktop"
          />
        ))}
      </nav>
    );
  }

  if (placement === "tablet") {
    return (
      <nav
        aria-label="التنقل على الأجهزة اللوحية"
        className="flex min-w-0 items-center gap-1 overflow-x-auto overscroll-x-contain py-2"
      >
        {items.map((item) => (
          <NavigationLink
            key={item.href}
            item={item}
            pathname={pathname}
            placement="tablet"
          />
        ))}
      </nav>
    );
  }

  return (
    <nav
      aria-label="التنقل على الأجهزة الصغيرة"
      className="fixed inset-x-0 bottom-0 z-50 border-t border-border bg-surface/95 px-2 pt-2 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] shadow-[0_-8px_24px_rgba(16,24,40,0.06)] backdrop-blur-md md:hidden"
    >
      <div className="mx-auto grid max-w-md grid-cols-4 gap-1">
        {items.map((item) => (
          <NavigationLink
            key={item.href}
            item={item}
            pathname={pathname}
            placement="mobile"
          />
        ))}
      </div>
    </nav>
  );
}
