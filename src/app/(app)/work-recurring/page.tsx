import type { Metadata } from "next";
import { Suspense } from "react";
import { firstPage } from "@/modules/sign-in/addresses";
import { getRecurring, openWork } from "@/modules/work/data";
import { RecurringHead, RecurringList } from "@/modules/work/recurring";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Recurring and checklists" };
export const instant = false;

type Props = { searchParams: Promise<{ page?: string | string[] }> };

export default async function RecurringPage({ searchParams }: Props) {
  if (!(await openWork())) return <NotFound home={firstPage} />;
  const page = pageOf((await searchParams).page);
  return (
    <Suspense
      fallback={
        <>
          <RecurringHead />
          <LoadingState />
        </>
      }
    >
      <All page={page} />
    </Suspense>
  );
}

async function All({ page }: { page: number }) {
  const list = await getRecurring(page);
  return (
    <>
      <RecurringHead canRepeat={list.may_add && list.can_repeat.length ? list.can_repeat : undefined} />
      <RecurringList list={list} page={page} />
    </>
  );
}
