import type { Metadata } from "next";
import { Suspense } from "react";
import { getMe } from "@/modules/me/data";
import { getSchedules } from "@/modules/reports/data";
import { ScheduleList, SchedulesHead } from "@/modules/reports/schedule-list";
import { firstPage } from "@/modules/sign-in/addresses";
import { NotFound } from "@/ui/not-found";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Scheduled emails" };
export const instant = false;

export default async function SchedulesPage() {
  const me = await getMe();
  if (!me.rights.includes("reports.schedule")) return <NotFound home={firstPage} />;
  return (
    <Suspense
      fallback={
        <>
          <SchedulesHead />
          <LoadingState />
        </>
      }
    >
      <Schedules />
    </Suspense>
  );
}

async function Schedules() {
  const page = await getSchedules();
  return (
    <>
      <SchedulesHead reports={page.reports} me={page.me} />
      <ScheduleList {...page} />
    </>
  );
}
