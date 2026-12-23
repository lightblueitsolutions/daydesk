import type { Metadata } from "next";
import { Suspense } from "react";
import { getPeople } from "@/modules/activity/data";
import { chosenDay, dateIn } from "@/modules/activity/day";
import { DayPicker } from "@/modules/activity/day-picker";
import { PeopleHead } from "@/modules/activity/head";
import { PeopleList } from "@/modules/activity/people";
import { getMe } from "@/modules/me/data";
import { DownloadButton } from "@/modules/reports/download";
import { firstPage } from "@/modules/sign-in/addresses";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "People" };
export const instant = false;

type Asked = Partial<Record<"day" | "find" | "page", string | string[]>>;

export default async function PeoplePage({ searchParams }: { searchParams: Promise<Asked> }) {
  const [me, asked] = await Promise.all([getMe(), searchParams]);
  if (!me.rights.includes("monitoring.view")) return <NotFound home={firstPage} />;
  const today = dateIn(me.time_zone);
  const day = chosenDay(asked.day, today);
  const find = typeof asked.find === "string" ? asked.find.slice(0, 100) : "";
  const page = pageOf(asked.page);
  return (
    <>
      <PeopleHead
        actions={
          <>
            <DayPicker day={day} today={today} />
            {me.rights.includes("reports.view") && (
              <DownloadButton name="people" title="People activity" asked={{ day, find }} />
            )}
          </>
        }
      />
      <Suspense key={day} fallback={<LoadingState />}>
        <List day={day} today={today} find={find} page={page} opensUsers={me.rights.includes("masters.view")} />
      </Suspense>
    </>
  );
}

async function List(asked: { day: string; today: string; find: string; page: number; opensUsers: boolean }) {
  return <PeopleList {...await getPeople(asked.day, asked.find, asked.page)} {...asked} />;
}
