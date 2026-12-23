import type { Metadata } from "next";
import { Suspense } from "react";
import { dateIn } from "@/modules/activity/day";
import { getMe } from "@/modules/me/data";
import { firstPage } from "@/modules/sign-in/addresses";
import { getTargets } from "@/modules/targets/data";
import { Targets, TargetsHead } from "@/modules/targets/page";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Targets" };
export const instant = false;

type Asked = Partial<Record<"page" | "goals", string | string[]>>;

export default async function TargetsPage({ searchParams }: { searchParams: Promise<Asked> }) {
  const [me, asked] = await Promise.all([getMe(), searchParams]);
  if (!me.rights.includes("monitoring.view")) return <NotFound home={firstPage} />;
  return (
    <Suspense
      fallback={
        <>
          <TargetsHead />
          <LoadingState />
        </>
      }
    >
      <List page={pageOf(asked.page)} goals={pageOf(asked.goals)} today={dateIn(me.time_zone)} />
    </Suspense>
  );
}

async function List({ page, goals, today }: { page: number; goals: number; today: string }) {
  const list = await getTargets(page, goals);
  return (
    <>
      <TargetsHead page={list} />
      <Targets list={list} today={today} page={page} goals={goals} />
    </>
  );
}
