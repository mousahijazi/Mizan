import "./globals.css";
import AppShell from "@/components/layout/app-shell";

export const metadata = {
  applicationName: "ميزان",
  manifest: "/manifest.json",
  title: {
    default: "ميزان | MIZAN",
    template: "%s | ميزان",
  },
  description: "أساس عربي لإدارة الشؤون المالية الشخصية.",
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f7f6" },
    { media: "(prefers-color-scheme: dark)", color: "#111a18" },
  ],
};

export default function RootLayout({ children }) {
  return (
    <html lang="ar" dir="rtl">
      <body className="min-h-dvh antialiased">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
