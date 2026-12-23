import "server-only";

import * as Sentry from "@sentry/nextjs";
import { asServer, run } from "@/lib/database/clients";
import { fileStoreIsSetUp, saveFile } from "@/lib/file-store/store";
import { patiently } from "@/lib/patiently";
import { makeMedia, type MediaJob } from "@/modules/export/media";
import { ownWords, type OwnWord } from "@/modules/words/words";
import { fileOf, reportTable, typeOf } from "./file";
import type { Part } from "./parts";
import type { Answer, Format, ReportName } from "./reports";

type Job = {
  kind: "report";
  id: string;
  report: ReportName;
  format: Format;
  from: string;
  to: string;
  /** When it was begun: what the database hears of later isn't in it. */
  now: string;
  path: string;
  time_zone: string;
  company: string;
  words: OwnWord[];
};

/** No new one is begun after this long, so that the scheduler's tick ends in time. */
const LAST_START = 60_000;

/** Makes the large reports that people asked for, those that go out by themselves, and the screenshots of a day, one after another. The database tells
 * each person when theirs is there. */
export async function makeWaitingReports() {
  if (!fileStoreIsSetUp()) return;
  const started = Date.now();
  while (Date.now() - started < LAST_START) {
    const job = await run<Job | ({ kind: "media" } & MediaJob) | null>(asServer(), "export_take");
    if (!job) return;
    try {
      const bytes = job.kind === "media" ? await makeMedia(job) : await make(job);
      await patiently(() => run(asServer(), "export_done", { job: job.id, path: job.path, bytes }));
    } catch (error) {
      // The database gives it out again in 5 minutes, 3 times in all, and then tells the person.
      Sentry.captureException(error, { fingerprint: ["job", "exports"] });
    }
  }
}

async function make({ id, report, format, path, time_zone, company, words, now, ...days }: Job) {
  const get = (page: number, size: number, part: Part = days) =>
    patiently(() =>
      run<Answer>(asServer(), "export_rows", {
        ...{ job: id, page, per_page: size, part_from: part.from, part_to: part.to, known_by: now },
      }),
    );
  const rows = async (...asked: Parameters<typeof get>) => (await get(...asked)).rows;
  const table = reportTable(report, await get(1, 200), ownWords(words), rows);
  const parts: Uint8Array[] = [];
  for await (const part of fileOf(format, table, { company, timeZone: time_zone })) parts.push(part);
  const file = Buffer.concat(parts);
  await patiently(() => saveFile(path, typeOf(format), file));
  return file.length;
}
