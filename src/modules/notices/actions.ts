"use server";

import * as Sentry from "@sentry/nextjs";
import { asPerson, run } from "@/lib/database/clients";

/** The person opened the bell. If this fails, the count comes back, which does no harm. */
export async function sawBell() {
  try {
    await run(await asPerson(), "bell_seen");
  } catch (error) {
    Sentry.captureException(error);
  }
}
