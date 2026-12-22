import { hasSchedulerKey } from "@/lib/scheduler-key";

/** Fails on purpose, to prove that server errors reach Sentry with personal data removed (docs/runbook.md). */
export function GET(request: Request) {
  if (!hasSchedulerKey(request)) return new Response(null, { status: 404 });
  throw new Error("Error check for asha@example.com on +91 98470 12345");
}
