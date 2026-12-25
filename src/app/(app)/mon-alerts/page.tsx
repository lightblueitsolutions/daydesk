import type { Metadata } from "next";
import { Suspense } from "react";
import { alertTabs, type AlertTab } from "@/modules/alerts/alerts";
import { getAlerts } from "@/modules/alerts/data";
import { Alerts, AlertsHead } from "@/modules/alerts/page";
import { getMe } from "@/modules/me/data";
import { idOf } from "@/modules/overview/overview";
import { whenOf, type When } from "@/modules/devices/device";
import { firstPage } from "@/modules/sign-in/addresses";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Alerts" };
export const instant = false;

export default async function AlertsPage({ searchParams }: PageProps<"/mon-alerts">) {
  const [{ rights, time_zone }, asked] = await Promise.all([getMe(), searchParams]);
  if (!rights.includes("alerts.view")) return <NotFound home={firstPage} />;
  const tab = alertTabs.find(([key]) => key === asked.tab)?.[0] ?? "new";
  const page = pageOf(asked.page);
  return (
    <Suspense
      key={`${tab} ${page}`}
      fallback={
        <>
          <AlertsHead />
          <LoadingState />
        </>
      }
    >
      <List
        tab={tab}
        page={page}
        open={idOf(typeof asked.alert === "string" ? asked.alert : undefined) ?? null}
        when={whenOf(new Date().toISOString(), time_zone)}
      />
    </Suspense>
  );
}

async function List({ open, ...shown }: { tab: AlertTab; page: number; open: string | null; when: When }) {
  const found = await getAlerts(shown.tab, shown.page, open);
  return (
    <>
      <AlertsHead page={found} />
      <Alerts {...found} {...shown} isGone={open !== null && !found.open} />
    </>
  );
}
