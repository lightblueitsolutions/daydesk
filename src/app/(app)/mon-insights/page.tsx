import type { Metadata } from "next";
import { Suspense } from "react";
import { dateIn } from "@/modules/activity/day";
import { getInsights } from "@/modules/insights/data";
import { InsightsHead, InsightsPage } from "@/modules/insights/page";
import { getMe } from "@/modules/me/data";
import { firstPage } from "@/modules/sign-in/addresses";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Anomalies and risk" };
export const instant = false;

type Asked = { page?: string | string[] };

export default async function Insights({ searchParams }: { searchParams: Promise<Asked> }) {
  const [me, asked] = await Promise.all([getMe(), searchParams]);
  if (!me.rights.includes("monitoring.view")) return <NotFound home={firstPage} />;
  const page = pageOf(asked.page);
  return (
    <>
      <InsightsHead />
      <Suspense key={page} fallback={<LoadingState />}>
        <Flags page={page} today={dateIn(me.time_zone)} />
      </Suspense>
    </>
  );
}

async function Flags({ page, today }: { page: number; today: string }) {
  return <InsightsPage {...await getInsights(page)} page={page} today={today} />;
}
