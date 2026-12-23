import "server-only";

import * as Sentry from "@sentry/nextjs";
import { asServer, run } from "@/lib/database/clients";
import { cleanUpIsSetUp, deleteFile } from "./store";

/** Deletes the files that nothing points to any more, 100 at a time. One that can't be deleted now is tried again. */
export async function deleteOldFiles() {
  if (!cleanUpIsSetUp()) return;
  const paths = await run<string[]>(asServer(), "files_to_delete");
  const gone: string[] = [];
  let failure: unknown;
  for (let next = 0; next < paths.length; next += 10) {
    const some = paths.slice(next, next + 10);
    const results = await Promise.allSettled(some.map(deleteFile));
    results.forEach((result, place) => {
      if (result.status === "fulfilled") gone.push(some[place]!);
      else failure = result.reason;
    });
    // The store doesn't answer, so the rest would fail too.
    if (failure) break;
  }
  if (gone.length) await run(asServer(), "files_deleted", { paths: gone });
  if (failure) Sentry.captureException(failure, { fingerprint: ["job", "old files"] });
}
