import type { Metadata } from "next";
import { Suspense } from "react";
import { getTyped } from "@/modules/activity/data";
import { dateIn } from "@/modules/activity/day";
import { addressOf, periodAsked, type Period } from "@/modules/activity/period";
import { PeriodPicker } from "@/modules/activity/period-picker";
import { TypingHead, TypingList } from "@/modules/activity/typing";
import { getMe } from "@/modules/me/data";
import { firstPage } from "@/modules/sign-in/addresses";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Typing and mouse" };
export const instant = false;

type Asked = Partial<Record<"period" | "from" | "to" | "page", string | string[]>>;

export default async function TypingPage({ searchParams }: { searchParams: Promise<Asked> }) {
  const [me, asked] = await Promise.all([getMe(), searchParams]);
  if (!me.rights.includes("monitoring.view")) return <NotFound home={firstPage} />;
  const today = dateIn(me.time_zone);
  const period = periodAsked(asked, today);
  return (
    <>
      <TypingHead actions={<PeriodPicker period={period} today={today} />} />
      <Suspense key={addressOf(period)} fallback={<LoadingState />}>
        <List period={period} page={pageOf(asked.page)} />
      </Suspense>
    </>
  );
}

async function List({ period, page }: { period: Period; page: number }) {
  return <TypingList {...await getTyped(period, page)} period={period} page={page} />;
}
