import type { Metadata } from "next";
import { getAlertRules } from "@/modules/alerts/data";
import { AlertRules } from "@/modules/alerts/rules";
import { openSettings } from "@/modules/settings/server";

export const metadata: Metadata = { title: "Alert rules" };
export const instant = false;

export default async function AlertRulesPage() {
  const me = await openSettings("/mon-alertrules");
  return <AlertRules {...await getAlertRules()} maySetNotifications={me.may("company.manage")} />;
}
