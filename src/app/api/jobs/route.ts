import * as Sentry from "@sentry/nextjs";
import { asServer, run } from "@/lib/database/clients";
import { deleteExpired, deleteOldFiles } from "@/lib/file-store/clean-up";
import { storeNewestProgram } from "@/lib/program";
import { hasSchedulerKey } from "@/lib/scheduler-key";
import { makeWaitingExport } from "@/modules/export/make";
import { sendWaitingMessages } from "@/modules/messages/send";
import { makeWaitingReports } from "@/modules/reports/make";

/** In seconds. A large report takes a while to make. */
export const maxDuration = 300;

type Failing = { job: string; problem: string };

/** The scheduler's tick, each minute (04-architecture.md section 20). The database runs whatever is due, and asks for messages, for files to delete, for data that is too old for large reports and for the next part of an export. A new version of the Windows program goes into the file store. */
export async function GET(request: Request) {
  if (!hasSchedulerKey(request)) return new Response(null, { status: 404 });
  const failing = await run<Failing[]>(asServer(), "jobs_run");
  for (const { job, problem } of failing)
    Sentry.captureException(new Error(`The job ${job} failed 3 times: ${problem}`), { fingerprint: ["job", job] });
  // The scheduler may call the site by another name than people do.
  const origin = process.env.VERCEL_ENV === "production" ? "https://daydesk.in" : new URL(request.url).origin;
  // One that fails doesn't stop the others.
  const steps = await Promise.allSettled([
    sendWaitingMessages(origin),
    deleteOldFiles(),
    deleteExpired(),
    makeWaitingReports(),
    makeWaitingExport(),
    storeNewestProgram(() => run<string | null>(asServer(), "program_in_use")),
  ]);
  for (const step of steps) if (step.status === "rejected") throw step.reason;
  return Response.json({ failing: failing.length }, { headers: { "Cache-Control": "no-store" } });
}
