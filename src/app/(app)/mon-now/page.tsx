import type { Metadata } from "next";
import { Suspense } from "react";
import { dateIn } from "@/modules/activity/day";
import { getMe } from "@/modules/me/data";
import { BoardHead, WorkingNow } from "@/modules/overview/board";
import { getBoard } from "@/modules/overview/data";
import { idOf } from "@/modules/overview/overview";
import { firstPage } from "@/modules/sign-in/addresses";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Working now" };
export const instant = false;

type Asked = Partial<Record<"place" | "page", string | string[]>>;

export default async function WorkingNowPage({ searchParams }: { searchParams: Promise<Asked> }) {
  const [me, asked] = await Promise.all([getMe(), searchParams]);
  if (!me.rights.includes("monitoring.view")) return <NotFound home={firstPage} />;
  return (
    <Suspense
      fallback={
        <>
          <BoardHead />
          <LoadingState />
        </>
      }
    >
      <Now place={idOf(asked.place)} page={pageOf(asked.page)} timeZone={me.time_zone} />
    </Suspense>
  );
}

async function Now(props: { place?: string; page: number; timeZone: string }) {
  const board = await getBoard(props.place, props.page);
  return <WorkingNow board={board} {...props} today={dateIn(props.timeZone)} />;
}
