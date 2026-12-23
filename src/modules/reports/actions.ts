"use server";

import { redirect } from "next/navigation";
import { sessionEnded } from "@/lib/database/clients";
import { fileStoreIsSetUp } from "@/lib/file-store/store";
import { change } from "@/modules/settings/server";
import { failed, wayBack } from "@/modules/sign-in/server";
import type { SaveResult } from "@/ui/form";
import { getChoices } from "./data";
import {
  filterKeys,
  reportAddress,
  reportsPage,
  tooLarge,
  type Filters,
  type ReportChoices,
  type ReportName,
} from "./reports";

/** The tasks of a project, for the box beside it. */
export async function tasksOf(project: string): Promise<ReportChoices["tasks"]> {
  try {
    return (await getChoices(project)).tasks;
  } catch (error) {
    if (sessionEnded(error)) redirect(await wayBack(reportsPage));
    failed(error, "");
    return [];
  }
}

/** Has a large report made in the background. `id` is new for each time the person asks. */
export async function makeReport(id: string, name: ReportName, filters: Filters): Promise<SaveResult> {
  if (!fileStoreIsSetUp()) return { ok: false, problem: "Couldn't start the report. Try again later." };
  const saved = await change(
    reportAddress(name, filters),
    "report_make",
    { id, report: name, filters },
    {
      too_many_rows: {
        problem: "This report has more than 10,00,000 rows. Choose fewer days or people.",
      },
      too_many: { problem: "3 of your reports are still being made. Wait for one of them, then try again." },
      ...Object.fromEntries(
        filterKeys.map((box) => [
          `invalid: ${box}`,
          { problem: "Something you chose is no longer there. Reload the page." },
        ]),
      ),
    },
    "Couldn't start the report. Try again.",
  );
  return saved.ok ? { ok: true, done: tooLarge } : saved;
}
