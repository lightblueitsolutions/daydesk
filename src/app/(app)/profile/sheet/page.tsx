import type { Metadata } from "next";
import { getWords } from "@/modules/company/mine";
import { profilesPage } from "@/modules/profiles/list";
import { getSheet } from "@/modules/profiles/sheet";
import { SheetPage } from "@/modules/profiles/sheet-page";
import { openSettings } from "@/modules/settings/server";
import { Fresh } from "@/ui/fresh";
import { NotFound } from "@/ui/not-found";

export const metadata: Metadata = { title: "Productivity sheet" };
export const instant = false;

/** Opened as /profile-sheet, for all counters and teams side by side, or /profile-sheet?for= one of them. */
export default async function ProfileSheetPage({ searchParams }: PageProps<"/profile/sheet">) {
  const [asked, me] = await Promise.all([searchParams, openSettings(profilesPage)]);
  const key = typeof asked.for === "string" ? asked.for : "all";
  const sheet = me.may("profiles.manage") ? await getSheet(key, await getWords()) : undefined;
  if (!sheet) return <NotFound home={profilesPage} />;
  return (
    <Fresh>
      <SheetPage key={key} sheet={sheet} />
    </Fresh>
  );
}
