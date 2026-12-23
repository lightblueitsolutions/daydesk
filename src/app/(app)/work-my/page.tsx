import type { Metadata } from "next";
import { Suspense } from "react";
import { firstPage } from "@/modules/sign-in/addresses";
import { getMyWork, openWork } from "@/modules/work/data";
import { MyTasks } from "@/modules/work/mine";
import { myTabOf, type MyTab } from "@/modules/work/work";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "My Work" };
export const instant = false;

type Props = { searchParams: Promise<Partial<Record<"tab" | "page", string | string[]>>> };

export default async function MyWorkPage({ searchParams }: Props) {
  const [mine, asked] = await Promise.all([openWork(), searchParams]);
  if (!mine) return <NotFound home={firstPage} />;
  return (
    <Suspense fallback={<LoadingState />}>
      <Mine tab={myTabOf(asked.tab)} page={pageOf(asked.page)} timeZone={mine.time_zone} />
    </Suspense>
  );
}

async function Mine({ timeZone, ...asked }: { tab: MyTab; page: number; timeZone: string }) {
  return <MyTasks {...asked} mine={await getMyWork(asked)} timeZone={timeZone} />;
}
