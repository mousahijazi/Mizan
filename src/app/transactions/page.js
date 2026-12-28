import TransactionsWorkspace from "@/components/transactions/transactions-workspace";
import PageHeading from "@/components/common/page-heading";

export default function TransactionsPage() {
  return (
    <>
      <PageHeading
        eyebrow="السجل المالي"
        title="المعاملات"
        description="سجّل الدخل والمصروفات والتحويلات الداخلية، وراجعها مع رصيدك المشتق من السجل."
      />
      <TransactionsWorkspace />
    </>
  );
}
