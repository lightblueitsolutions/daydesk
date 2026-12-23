import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { chosenDay, dateIn } from "@/modules/activity/day";
import { firstPage } from "@/modules/sign-in/addresses";
import { getUntagged, getWorkMenu, openWork } from "@/modules/work/data";
import { Untagged, UntaggedHead } from "@/modules/work/untagged";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const instant = false;
export const metadata: Metadata = { title: "Untagged time" };

type Props = { searchParams: Promise<Partial<Record<"day" | "page", string | string[]>>> };

export default async function UntaggedPage({ searchParams }: Props) {
  const [me, menu, asked] = await Promise.all([openWork(), getWorkMenu(), searchParams]);
  if (!me) return <NotFound home={firstPage} />;
  // 03-screens.md section 6: someone whose time isn't measured isn't told that this page exists.
  if (!menu?.untagged) redirect(firstPage);
  const today = dateIn(me.time_zone);
  const look = { day: chosenDay(asked.day, today), today, page: pageOf(asked.page) };
  return (
    <>
      <UntaggedHead look={look} />
      <Suspense key={`${look.day} ${look.page}`} fallback={<LoadingState />}>
        <List look={look} timeZone={me.time_zone} />
      </Suspense>
    </>
  );
}

async function List({ look, timeZone }: { look: { day: string; today: string; page: number }; timeZone: string }) {
  return <Untagged look={look} list={await getUntagged(look)} timeZone={timeZone} />;
}
