import type { Metadata } from "next";
import { Suspense } from "react";
import { getPeople } from "@/modules/activity/data";
import { chosenDay, dateIn } from "@/modules/activity/day";
import { DayPicker } from "@/modules/activity/day-picker";
import { PeopleHead } from "@/modules/activity/head";
import { PeopleList } from "@/modules/activity/people";
import { getMe } from "@/modules/me/data";
import { firstPage } from "@/modules/sign-in/addresses";
import { NotFound } from "@/ui/not-found";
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
  const page = Math.min(Number(/^\d{1,6}$/.exec(String(asked.page))?.[0] ?? 1) || 1, 100_000);
  return (
    <>
      <PeopleHead actions={<DayPicker day={day} today={today} />} />
      <Suspense key={day} fallback={<LoadingState />}>
        <List day={day} today={today} find={find} page={page} />
      </Suspense>
    </>
  );
}

async function List(asked: { day: string; today: string; find: string; page: number }) {
  return <PeopleList {...await getPeople(asked.day, asked.find, asked.page)} {...asked} />;
}
