import type { Metadata } from "next";
import { getRetention } from "@/modules/retention/data";
import { DataRetention } from "@/modules/retention/page";
import { retentionPage } from "@/modules/retention/retention";
import { openSettings } from "@/modules/settings/server";

export const metadata: Metadata = { title: "Data Retention" };
export const instant = false;
/** In seconds. Looking for the oldest data of a large company takes a while. */
export const maxDuration = 120;

export default async function RetentionPage() {
  await openSettings(retentionPage);
  const { months, may_change } = await getRetention();
  return <DataRetention months={months} mayChange={may_change} />;
}
