import "server-only";

import * as Sentry from "@sentry/nextjs";
import { asServer, run } from "@/lib/database/clients";
import { cleanUpIsSetUp, deleteFile } from "./store";

type Waiting = { paths: string[] };
type Capture = Waiting & { kind: string; customer: string; key: { id: string } };
type Step = { more: boolean; captures: Capture[]; problem?: string | null };

/** Deletes the files of some rows, 20 rows at a time. Answers the rows whose files are all gone, those with a file that
 * couldn't be deleted, and why. When none of 20 rows can be deleted the store doesn't answer, and the rest isn't tried. */
async function deleteFilesOf<T extends Waiting>(rows: T[]) {
  const gone: T[] = [];
  const stuck: T[] = [];
  let failure: unknown;
  for (let next = 0; next < rows.length; next += 20) {
    const some = rows.slice(next, next + 20);
    const results = await Promise.allSettled(some.map(({ paths }) => Promise.all(paths.map(deleteFile))));
    results.forEach((result, place) => {
      (result.status === "fulfilled" ? gone : stuck).push(some[place]!);
      if (result.status === "rejected") failure = result.reason;
    });
    if (some.length === 20 && results.every(({ status }) => status === "rejected"))
      return { gone, stuck, failure, down: true };
  }
  return { gone, stuck, failure, down: false };
}

/** Deletes the files that nothing points to any more, 100 at a time. One that can't be deleted now is tried again. */
export async function deleteOldFiles() {
  if (!cleanUpIsSetUp()) return;
  const paths = await run<string[]>(asServer(), "files_to_delete");
  const { gone, failure } = await deleteFilesOf(paths.map((path) => ({ paths: [path] })));
  if (gone.length) await run(asServer(), "files_deleted", { paths: gone.flatMap((row) => row.paths) });
  if (failure) Sentry.captureException(failure, { fingerprint: ["job", "old files"] });
}

/** No new part is begun after this long, so that the scheduler's tick ends in time. The next tick goes on. */
const LAST_START = 60_000;

/**
 * Deletes what the night found to be older than its company keeps it: the file first, then its row. The row of a file
 * that can't be deleted stays, and is tried again at the next tick (04-architecture.md section 10). It holds up no others.
 */
export async function deleteExpired() {
  const started = Date.now();
  const with_files = cleanUpIsSetUp();
  const skip: string[] = [];
  let failure: unknown;
  while (Date.now() - started < LAST_START) {
    const { more, captures, problem } = await run<Step>(
      asServer(),
      "expired_take",
      { with_files, skip: [...skip] },
      200,
    );
    if (problem) failure = new Error(`The data of a customer that left can't be deleted: ${problem}`);
    if (!more) break;
    const done = await deleteFilesOf(captures);
    if (done.gone.length) await run(asServer(), "expired_gone", { captures: done.gone });
    failure = done.failure ?? failure;
    if (done.down) break;
    skip.push(...done.stuck.map(({ key }) => key.id));
  }
  if (failure) Sentry.captureException(failure, { fingerprint: ["job", "retention"] });
}
