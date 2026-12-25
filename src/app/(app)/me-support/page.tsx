import type { Metadata } from "next";
import { getMe } from "@/modules/me/data";
import { RequestForm } from "@/modules/support/request-form";
import { PageHead } from "@/ui/page";

export const metadata: Metadata = { title: "Support" };
export const instant = false;

export default async function SupportRequestPage() {
  const me = await getMe();
  return (
    <>
      <PageHead
        title="Support"
        description="Something in DayDesk doesn't work, or you have a question about it? Write to DayDesk support here."
      />
      <div className="stack">
        <RequestForm orgId={me.org_id} email={me.email} superAdmin={me.super_admin} />
      </div>
    </>
  );
}
