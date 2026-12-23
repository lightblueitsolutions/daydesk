import type { Metadata } from "next";
import { Suspense } from "react";
import { dateIn } from "@/modules/activity/day";
import { getMe } from "@/modules/me/data";
import { getScorecard } from "@/modules/reports/data";
import { ScorecardHead, ScorecardRows } from "@/modules/reports/scorecard";
import { firstPage } from "@/modules/sign-in/addresses";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Weekly scorecard" };
export const instant = false;

export default async function ScorecardPage({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  const [me, asked] = await Promise.all([getMe(), searchParams]);
  if (!["reports.view", "monitoring.view"].every((right) => me.rights.includes(right)))
    return <NotFound home={firstPage} />;
  return (
    <Suspense
      fallback={
        <>
          <ScorecardHead />
          <LoadingState />
        </>
      }
    >
      <Card page={pageOf(asked.page)} today={dateIn(me.time_zone)} />
    </Suspense>
  );
}

async function Card({ page, today }: { page: number; today: string }) {
  const card = await getScorecard(undefined, page);
  return (
    <>
      <ScorecardHead week={card.week} today={today} />
      <ScorecardRows card={card} page={page} />
    </>
  );
}
