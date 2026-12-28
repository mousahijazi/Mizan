import AccountsWorkspace from "@/components/accounts/accounts-workspace";
import PageHeading from "@/components/common/page-heading";

export default function AccountsPage() {
  return (
    <>
      <PageHeading
        eyebrow="مساحتك المالية"
        title="الحسابات"
        description="أنشئ حساباتك النقدية والبنكية، وسجّل عملياتك، وراجع الأرصدة الحالية المشتقة من سجلّك."
      />
      <AccountsWorkspace />
    </>
  );
}
