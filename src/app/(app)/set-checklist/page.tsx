import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getChecklist } from "@/modules/checklist/data";
import { Checklist } from "@/modules/checklist/panel";
import { getMe } from "@/modules/me/data";
import { firstPage } from "@/modules/sign-in/addresses";
import { PageHead } from "@/ui/page";

export const metadata: Metadata = { title: "First-login checklist" };
export const instant = false;

export default async function ChecklistPage() {
  const me = await getMe();
  if (!me.rights.includes("masters.manage")) redirect(firstPage);
  return (
    <>
      <PageHead
        title="First-login checklist"
        description="It stays on the home page until every item is done. Each item ticks when done."
      />
      <Checklist done={await getChecklist()} />
    </>
  );
}
