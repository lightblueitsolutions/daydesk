import * as Sentry from "@sentry/nextjs";
import { asServer, run } from "@/lib/database/clients";
import { hasSchedulerKey } from "@/lib/scheduler-key";
import { sendWaitingEmails } from "@/modules/notices/send";

type Failing = { job: string; problem: string };

/** The scheduler's tick, each minute (04-architecture.md section 20). The database runs whatever is due, and asks for emails. */
export async function GET(request: Request) {
  if (!hasSchedulerKey(request)) return new Response(null, { status: 404 });
  const failing = await run<Failing[]>(asServer(), "jobs_run");
  for (const { job, problem } of failing)
    Sentry.captureException(new Error(`The job ${job} failed 3 times: ${problem}`), { fingerprint: ["job", job] });
  await sendWaitingEmails();
  return Response.json({ failing: failing.length }, { headers: { "Cache-Control": "no-store" } });
}
