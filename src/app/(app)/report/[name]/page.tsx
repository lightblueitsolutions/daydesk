import type { Metadata } from "next";
import { Suspense } from "react";
import { DatabaseRefusal } from "@/lib/database/clients";
import { dateIn, daysAfter } from "@/modules/activity/day";
import { getWords } from "@/modules/company/mine";
import { getMe, type Me } from "@/modules/me/data";
import { getChoices, getReport, rowsOnAPage } from "@/modules/reports/data";
import { ReportFilters } from "@/modules/reports/filters";
import { ReportHead, ReportRows } from "@/modules/reports/report";
import {
  aboutReports,
  filtersOf,
  reportAddress,
  reportNamed,
  reportPageOf,
  reportsPage,
  type Answer,
  type Filters,
  type ReportName,
} from "@/modules/reports/reports";
import { firstPage } from "@/modules/sign-in/addresses";
import { NotFound } from "@/ui/not-found";
import { LoadingState } from "@/ui/states";

type Props = {
  params: Promise<{ name: string }>;
  searchParams: Promise<Partial<Record<string, string | string[]>>>;
};

export const instant = false;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const name = reportNamed((await params).name);
  return { title: name ? aboutReports(await getWords())[name][0] : "Report" };
}

/** Opened as /report-attendance (next.config.ts). All reports use this one page. */
export default async function ReportPage({ params, searchParams }: Props) {
  const [me, typed, asked] = await Promise.all([getMe(), params, searchParams]);
  if (!me.rights.includes("reports.view")) return <NotFound home={firstPage} />;
  const name = reportNamed(typed.name);
  if (!name) return <NotFound home={reportsPage} />;
  const chosen = filtersOf(asked);
  const today = dateIn(me.time_zone);
  // As the database has it, too: the last 7 days that are over.
  const filters = { ...chosen, from: chosen.from ?? daysAfter(today, -7), to: chosen.to ?? daysAfter(today, -1) };
  const page = reportPageOf(asked);
  return (
    <Suspense
      key={reportAddress(name, filters, page)}
      fallback={
        <>
          <ReportHead name={name} filters={filters} />
          <LoadingState />
        </>
      }
    >
      <Report name={name} filters={filters} page={page} today={today} me={me} />
    </Suspense>
  );
}

type Shown = { name: ReportName; filters: Filters & { from: string; to: string }; page: number; today: string; me: Me };

async function Report({ name, filters, page, today, me }: Shown) {
  const choices = await getChoices(filters.project);
  if (!choices.reports.includes(name)) return <NotFound home={reportsPage} />;
  const answer = await getReport(name, filters, page).catch((error): Answer => {
    // Something that was chosen is gone, or was never there for this person.
    if (!(error instanceof DatabaseRefusal && error.code.startsWith("invalid: "))) throw error;
    return { found: 0, rows: [], from: filters.from, to: filters.to, one_person: false, chosen: {}, large: false };
  });
  return (
    <>
      <ReportHead
        name={name}
        filters={filters}
        large={answer.large}
        schedule={me.rights.includes("reports.schedule") ? { reports: choices.reports, me } : undefined}
      />
      <div className="stack">
        <ReportFilters name={name} filters={filters} choices={choices} today={today} />
        <ReportRows name={name} answer={answer} filters={filters} page={page} size={rowsOnAPage} />
      </div>
    </>
  );
}
