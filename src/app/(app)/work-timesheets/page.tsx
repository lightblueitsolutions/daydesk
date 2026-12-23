import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { dateIn } from "@/modules/activity/day";
import { firstPage } from "@/modules/sign-in/addresses";
import { getSheet, getSheets, getWorkMenu, openWork } from "@/modules/work/data";
import { sheetLook, sheetsAddress, type SheetLook } from "@/modules/work/reconcile";
import { OneSheet, Timesheets, TimesheetsHead } from "@/modules/work/timesheets";
import { Icon } from "@/ui/icon";
import { NotFound } from "@/ui/not-found";
import { LoadingState } from "@/ui/states";

export const instant = false;
export const metadata: Metadata = { title: "Timesheets" };

type Props = { searchParams: Promise<Partial<Record<"week" | "tab" | "page" | "who", string | string[]>>> };

export default async function TimesheetsPage({ searchParams }: Props) {
  const [me, menu, asked] = await Promise.all([openWork(), getWorkMenu(), searchParams]);
  if (!me || !menu) return <NotFound home={firstPage} />;
  const today = dateIn(me.time_zone);
  const look = sheetLook(asked, today);
  const measured = menu.untagged;
  return (
    <Suspense
      fallback={
        <>
          <TimesheetsHead look={look} measured={measured} />
          <LoadingState />
        </>
      }
    >
      {look.who ? <TheirSheet look={look} who={look.who} /> : <Lists look={look} measured={measured} />}
    </Suspense>
  );
}

async function Lists({ look, measured }: { look: SheetLook; measured: boolean }) {
  const [mine, list] = await Promise.all([getSheet(look.week), getSheets(look)]);
  const listed = !!list && (list.found > 0 || list.elsewhere.length > 0);
  // Someone without a timesheet of their own has only the list.
  const shown: SheetLook = { ...look, tab: mine && (look.tab === "mine" || !listed) ? "mine" : "approve" };
  return (
    <>
      <TimesheetsHead look={shown} measured={measured} file={!!mine || !!list?.found} />
      <Timesheets look={shown} mine={mine} list={list} />
    </>
  );
}

async function TheirSheet({ look, who }: { look: SheetLook; who: string }) {
  const sheet = await getSheet(look.week, who);
  if (!sheet) return <NotFound home={firstPage} />;
  return (
    <>
      <TimesheetsHead look={look} measured file />
      <p style={{ marginBottom: 12 }}>
        <Link className="back" href={sheetsAddress({ week: look.week, tab: "approve" })}>
          <Icon name="chevron-left" size={14} /> All timesheets of the week
        </Link>
      </p>
      <OneSheet sheet={sheet} today={look.today} whose />
    </>
  );
}
