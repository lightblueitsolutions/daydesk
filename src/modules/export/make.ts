import "server-only";

import * as Sentry from "@sentry/nextjs";
import { asServer, run } from "@/lib/database/clients";
import { fileStoreIsSetUp, openFile, readIfThere, saveLarge } from "@/lib/file-store/store";
import type { Cell } from "@/lib/files/cell";
import { excelFile } from "@/lib/files/excel";
import { zipFile } from "@/lib/files/zip";
import { patiently } from "@/lib/patiently";
import { fileOf, reportTable } from "@/modules/reports/file";
import { reportNames, reportTitle, type Answer, type ReportName } from "@/modules/reports/reports";
import { ownWords, type OwnWord } from "@/modules/words/words";
import { cutPart, type Reached } from "./cut";
import { mostBytes, mostFiles } from "./export";
import { exportLists } from "./lists";
import { filesOf, listFiles, reportFiles, type FileRow, type ListAbout } from "./steps";

type Job = {
  id: string;
  path: string;
  /** How often this part was begun, this time included. */
  tries: number;
  reached: Reached | null;
  from: string;
  to: string;
  time_zone: string;
  company: string;
  reports: ReportName[];
  words: OwnWord[];
};

/** No other file is begun after this long, so that the part is saved before the scheduler's 5 minutes end. When it didn't come in time before, it gets shorter. */
const lastStart = (tries: number) => (tries > 1 ? 60_000 : 150_000);
/** The most that the database gives. */
const ROWS_AT_ONCE = 20_000;
const FILE_KINDS = ["screenshots", "recordings", "pages", "attachments"];

/** Makes the next part of an export of all data. The database tells the Super Admin when the last one is there. */
export async function makeWaitingExport() {
  if (!fileStoreIsSetUp()) return;
  const job = await run<Job | null>(asServer(), "export_part_take");
  if (!job) return;
  try {
    await makePart(job);
  } catch (error) {
    // The database gives the same part out again, and says on the page that it failed.
    Sentry.captureException(error, { fingerprint: ["job", "export of all data"] });
  }
}

async function makePart(job: Job) {
  const started = Date.now();
  const missing: string[] = [];
  const goOn = () => Date.now() - started < lastStart(job.tries);
  const part = cutPart(stepsOf(job, missing), job.reached, { bytes: mostBytes, files: mostFiles, goOn }, missing);
  const bytes = await saveLarge(job.path, "application/zip", zipFile(part.entries));
  await patiently(() =>
    run(asServer(), "export_part_done", { job: job.id, path: job.path, bytes, reached: part.reached() }),
  );
}

/** What an export has, in this order. A part that begins later finds its place by the name of the step. */
function stepsOf({ id, from, to, time_zone, company, reports, words: own }: Job, missing: string[]) {
  const words = ownWords(own);
  const ask = <T>(name: string, values: object) =>
    patiently(() => run<T>(asServer(), name, { job: id, ...values }, 60));

  const reportOf = (report: ReportName) => {
    const get = (days: { from: string; to: string }, page: number, size: number, part = days) =>
      ask<Answer>("export_report", {
        ...{
          report,
          page,
          per_page: size,
          from_day: days.from,
          to_day: days.to,
          part_from: part.from,
          part_to: part.to,
        },
      });
    return reportFiles(
      report,
      reportTitle(report, words),
      { from, to },
      {
        count: async (first, last) => (await get({ from: first, to: last }, 1, 1)).found,
        file: async function* (first, last) {
          const days = { from: first, to: last };
          const table = reportTable(report, await get(days, 1, 200), words, async (page, size, part) => {
            return (await get(days, page, size, part)).rows;
          });
          yield* fileOf("xlsx", table, { company, timeZone: time_zone });
        },
      },
    );
  };
  const list = (about: ListAbout) =>
    listFiles(about, {
      rows: (after) => ask("export_rows_of", { list: about.list, after, most: ROWS_AT_ONCE }),
      file: (_, rows: AsyncIterable<Cell[]>) =>
        excelFile([{ name: about.file.replace(/^.*\//, ""), columns: about.columns, rows }]),
    });

  const files = (kind: string) =>
    filesOf(
      kind,
      {
        page: (after, most) => ask<FileRow[]>("export_files", { kind, after, most }),
        small: (path) => patiently(() => readIfThere(path)),
        large: (path) => patiently(() => openFile(path)),
      },
      missing,
    );

  // One that the person may not open has nothing, but keeps its place: a part that goes on after it finds it.
  const allReports = reportNames.map((report) =>
    reports.includes(report) ? reportOf(report) : { name: `report ${report}`, entries: async function* () {} },
  );
  return [...allReports, ...exportLists(words).map(list), ...FILE_KINDS.map(files)];
}
