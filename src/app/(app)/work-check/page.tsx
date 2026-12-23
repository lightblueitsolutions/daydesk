import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { chosenDay, dateIn } from "@/modules/activity/day";
import { getWords } from "@/modules/company/mine";
import { firstPage } from "@/modules/sign-in/addresses";
import { shownOf, type Shown } from "@/modules/work/checks";
import { Checks, ChecksHead } from "@/modules/work/checks-page";
import { getChecks, openWork } from "@/modules/work/data";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const instant = false;

export async function generateMetadata(): Promise<Metadata> {
  const { task } = await getWords();
  return { title: `${task.One} vs activity` };
}

type Props = { searchParams: Promise<Partial<Record<"day" | "show" | "page", string | string[]>>> };

export default async function ChecksPage({ searchParams }: Props) {
  const [me, asked] = await Promise.all([openWork(), searchParams]);
  if (!me) return <NotFound home={firstPage} />;
  // 03-screens.md section 6: a page that isn't theirs leads to their first page.
  if (!me.rights.includes("checks.view")) redirect(firstPage);
  const today = dateIn(me.time_zone);
  const look = { day: chosenDay(asked.day, today), today, show: shownOf(asked.show), page: pageOf(asked.page) };
  return (
    <Suspense
      fallback={
        <>
          <ChecksHead look={look} />
          <LoadingState />
        </>
      }
    >
      <One look={look} timeZone={me.time_zone} />
    </Suspense>
  );
}

type Look = { day: string; today: string; show: Shown; page: number };

async function One({ look, timeZone }: { look: Look; timeZone: string }) {
  const found = await getChecks(look);
  return (
    <>
      <ChecksHead look={look} found={found} />
      <Checks look={look} found={found} timeZone={timeZone} />
    </>
  );
}
