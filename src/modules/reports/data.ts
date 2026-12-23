import "server-only";

import { cache } from "react";
import { asPerson, run } from "@/lib/database/clients";
import { scoresOnAPage, type Scorecard } from "./pages";
import type { Answer, Filters, ReportChoices, ReportName } from "./reports";

export const rowsOnAPage = 50;

/** One page of a report. */
export const getReport = async (name: ReportName, filters: Filters, page: number, size = rowsOnAPage) =>
  run<Answer>(await asPerson(), "report_run", { report: name, filters, page, per_page: size });

/** The reports that this person may open, and what the boxes above one offer. Tasks are those of the chosen project. */
export const getChoices = cache(async (project?: string) =>
  run<ReportChoices>(await asPerson(), "report_choices", { in_project: project ?? null }),
);

/** The week of a Monday, or the last whole one. */
export const getScorecard = async (week: string | undefined, page: number, size = scoresOnAPage) =>
  run<Scorecard>(await asPerson(), "scorecard_page", { week: week ?? null, page, per_page: size });

/** A report that was made in the background, for as long as its file is there. */
export const openMade = async (id: string) =>
  run<{ path: string; report: ReportName; made_on: string } | null>(await asPerson(), "export_open", { id });
