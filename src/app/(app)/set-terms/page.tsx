import type { Metadata } from "next";
import { getMyCompany } from "@/modules/company/mine";
import { openSettings } from "@/modules/settings/server";
import { OwnWords } from "@/modules/words/panel";
import { PageHead } from "@/ui/page";

export const metadata: Metadata = { title: "Terminology Master" };
export const instant = false;

export default async function WordsPage() {
  await openSettings("/set-terms");
  return (
    <>
      <PageHead
        title="Terminology Master"
        description="Rename product words. Saved words show on every screen. Empty box = the product word."
      />
      <OwnWords words={(await getMyCompany()).words} />
    </>
  );
}
