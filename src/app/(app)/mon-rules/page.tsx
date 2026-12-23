import type { Metadata } from "next";
import { getRules } from "@/modules/rules/data";
import { Rules } from "@/modules/rules/list";
import { rulesPage } from "@/modules/rules/rules";
import { openSettings } from "@/modules/settings/server";

export const metadata: Metadata = { title: "Rules" };
export const instant = false;

export default async function RulesPage() {
  const me = await openSettings(rulesPage);
  return <Rules page={await getRules()} timeZone={me.time_zone} />;
}
