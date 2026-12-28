import PageHeading from "@/components/common/page-heading";
import PartyDetailsWorkspace from "@/components/parties/party-details-workspace";

export default async function PartyDetailsPage({ params }) {
  const { id } = await params;

  return (
    <>
      <PageHeading
        eyebrow="سجل الجهات"
        title="تفاصيل الطرف"
        description="الطرق المحفوظة وتاريخ العمليات المرتبطة بهذا الطرف."
      />
      <PartyDetailsWorkspace partyId={id} />
    </>
  );
}
