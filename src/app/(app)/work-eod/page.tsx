import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { chosenDay, dateIn } from "@/modules/activity/day";
import { firstPage } from "@/modules/sign-in/addresses";
import { getReports, getWorkMenu, openWork } from "@/modules/work/data";
import { Reports, ReportsHead } from "@/modules/work/reports";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const instant = false;
export const metadata: Metadata = { title: "Daily report" };

type Props = { searchParams: Promise<Partial<Record<"day" | "page", string | string[]>>> };

export default async function ReportsPage({ searchParams }: Props) {
  const [me, menu, asked] = await Promise.all([openWork(), getWorkMenu(), searchParams]);
  if (!me) return <NotFound home={firstPage} />;
  // The company has switched both reports off.
  if (!menu?.reports) redirect(firstPage);
  const today = dateIn(me.time_zone);
  const look = { day: chosenDay(asked.day, today), today, page: pageOf(asked.page) };
  return (
    <Suspense
      fallback={
        <>
          <ReportsHead />
          <LoadingState />
        </>
      }
    >
      <List look={look} timeZone={me.time_zone} />
    </Suspense>
  );
}

async function List({ look, timeZone }: { look: { day: string; today: string; page: number }; timeZone: string }) {
  const list = await getReports(look);
  return (
    <>
      <ReportsHead look={look} asks={list} />
      <Reports look={look} list={list} timeZone={timeZone} />
    </>
  );
}
