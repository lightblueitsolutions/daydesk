"use server";

import * as Sentry from "@sentry/nextjs";
import { asPerson, run } from "@/lib/database/clients";

/** The person opened the bell, whose newest notice came at this time. If this fails, the count comes back, which does no
 * harm. */
export async function sawBell(newest: string) {
  try {
    await run(await asPerson(), "bell_seen", { up_to: newest });
  } catch (error) {
    Sentry.captureException(error);
  }
}
