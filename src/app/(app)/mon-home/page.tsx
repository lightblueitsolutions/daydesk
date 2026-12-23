import type { Metadata } from "next";
import { Suspense } from "react";
import { dateIn, daysAfter } from "@/modules/activity/day";
import { getChecklist } from "@/modules/checklist/data";
import { ChecklistReminder } from "@/modules/checklist/reminder";
import { getMe } from "@/modules/me/data";
import { getSummary } from "@/modules/overview/data";
import { idOf } from "@/modules/overview/overview";
import { SummaryHead, SummaryPage } from "@/modules/overview/summary";
import { firstPage } from "@/modules/sign-in/addresses";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Yesterday's summary" };
export const instant = false;

type Asked = Partial<Record<"team" | "page", string | string[]>>;

export default async function MonitorHomePage({ searchParams }: { searchParams: Promise<Asked> }) {
  const [me, asked] = await Promise.all([getMe(), searchParams]);
  if (!me.rights.includes("monitoring.view")) return <NotFound home={firstPage} />;
  const today = dateIn(me.time_zone);
  const day = daysAfter(today, -1);
  return (
    <Suspense
      fallback={
        <>
          <SummaryHead day={day} />
          <LoadingState />
        </>
      }
    >
      <Yesterday
        day={day}
        today={today}
        team={idOf(asked.team)}
        page={pageOf(asked.page)}
        setsUp={me.rights.includes("masters.manage")}
        mayDownload={me.rights.includes("reports.view")}
      />
    </Suspense>
  );
}

type Shown = { day: string; today: string; team?: string; page: number; setsUp: boolean; mayDownload: boolean };

async function Yesterday(props: Shown) {
  const { setsUp, ...shown } = props;
  const [summary, steps] = await Promise.all([
    getSummary(shown.day, shown.team, shown.page),
    // The page is there without the reminder too.
    setsUp ? getChecklist().catch(() => undefined) : undefined,
  ]);
  return (
    <SummaryPage summary={summary} {...shown}>
      {steps && <ChecklistReminder done={steps} />}
    </SummaryPage>
  );
}
