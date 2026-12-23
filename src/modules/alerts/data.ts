import "server-only";

import * as Sentry from "@sentry/nextjs";
import { asPerson, run } from "@/lib/database/clients";
import type { AlertRulesPage, AlertsPage, AlertTab, MyAlert } from "./alerts";

export const getAlerts = async (tab: AlertTab, page: number, open: string | null) =>
  run<AlertsPage>(await asPerson(), "alerts_page", { tab, page, open_alert: open });

export const getMyAlerts = async (page: number) =>
  run<{ found: number; alerts: MyAlert[] }>(await asPerson(), "my_alerts", { page });

export const getAlertRules = async () => run<AlertRulesPage>(await asPerson(), "alert_rules_page");

/** How many new alerts the person sees, and how many about themselves. Nothing where they have no such page. */
const getCounts = async () =>
  run<{ new: number | null; mine: number | null }>(await asPerson(), "alert_counts").catch((error) => {
    // A number in the menu isn't worth a broken page.
    Sentry.captureException(error);
    return { new: null, mine: null };
  });
export function countAlerts() {
  const counts = getCounts();
  return { new: counts.then((one) => one.new ?? 0), mine: counts.then((one) => one.mine ?? 0) };
}
