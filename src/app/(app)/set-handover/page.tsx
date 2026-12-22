import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getHandover, getHandoverChoices } from "@/modules/handover/data";
import { ConfirmHandover, StartHandover } from "@/modules/handover/forms";
import { getMe } from "@/modules/me/data";
import { firstPage } from "@/modules/sign-in/addresses";
import { PageHead } from "@/ui/page";

export const metadata: Metadata = { title: "Hand over Super Admin" };
export const instant = false;

export default async function HandoverPage() {
  const [me, handover] = await Promise.all([getMe(), getHandover()]);
  if (!handover && !me.super_admin) redirect(firstPage);
  return (
    <>
      <PageHead
        title="Hand over Super Admin"
        description="Make someone else the Super Admin. Needed before the only Super Admin can be deactivated."
      />
      {handover ? (
        <ConfirmHandover handover={handover} timeZone={me.time_zone} />
      ) : (
        <StartHandover {...await getHandoverChoices()} />
      )}
    </>
  );
}
