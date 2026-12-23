import "server-only";

import { cache } from "react";
import { asPerson, asServer, run } from "@/lib/database/clients";
import { visitorAddress } from "@/lib/database/visitor";
import type { Waits } from "@/modules/sign-in/data";
import { scoresOnAPage, type Scorecard } from "./pages";
import type { Answer, Filters, Format, ReportChoices, ReportName } from "./reports";
import type { SchedulesPage } from "./schedules";

export const rowsOnAPage = 50;

type MadeFile = { path: string; report: ReportName; format: Format; made_on: string };

/** One page of a report, or of some of its days as they were known at one moment. */
export const getReport = async (
  name: ReportName,
  filters: Filters,
  page: number,
  size = rowsOnAPage,
  part?: { from: string; to: string },
  known_by?: string,
) =>
  run<Answer>(await asPerson(), "report_run", {
    ...{ report: name, filters, page, per_page: size, known_by: known_by ?? null },
    ...{ part_from: part?.from ?? null, part_to: part?.to ?? null },
  });

/** The reports that this person may open, and what the boxes above one offer. Tasks are those of the chosen project. */
export const getChoices = cache(async (project?: string) =>
  run<ReportChoices>(await asPerson(), "report_choices", { in_project: project ?? null }),
);

/** The week of a Monday, or the last whole one. */
export const getScorecard = async (week: string | undefined, page: number, size = scoresOnAPage) =>
  run<Scorecard>(await asPerson(), "scorecard_page", { week: week ?? null, page, per_page: size });

/** A report that was made in the background, for as long as its file is there. */
export const openMade = async (id: string) =>
  run<(Omit<MadeFile, "path"> & { path: string | null }) | null>(await asPerson(), "export_open", { id });

/** The same for the link in an email to someone outside the company. The link is the key, so nobody has to sign in. */
export const openShared = async (token: string) =>
  run<MadeFile | Waits | null>(asServer(), "export_shared", { token, from_ip: await visitorAddress() });

export const getSchedules = async () => run<SchedulesPage>(await asPerson(), "schedules_page");

/** For the menu. Without an answer it shows no number. */
export async function countSchedules() {
  const person = await asPerson();
  const { count } = await person.from("report_schedules").select("id", { count: "exact", head: true });
  return count ?? 0;
}
