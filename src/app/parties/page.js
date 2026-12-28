import PageHeading from "@/components/common/page-heading";
import PartiesWorkspace from "@/components/parties/parties-workspace";

export default function PartiesPage() {
  return (
    <>
      <PageHeading
        eyebrow="سجل الجهات"
        title="الأطراف الخارجية"
        description="أدر الأشخاص والجهات التي تتعامل معها وطرق الدفع التعريفية المرتبطة بهم. هذه الجهات ليست حساباتك الشخصية."
      />
      <PartiesWorkspace />
    </>
  );
}
