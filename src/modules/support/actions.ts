"use server";

import * as Sentry from "@sentry/nextjs";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { asPerson, run, sessionEnded } from "@/lib/database/clients";
import { wayBack } from "@/modules/sign-in/server";

/** Answers what went wrong, or nothing. */
export async function switchSupportAccess(on: boolean): Promise<string | undefined> {
  try {
    await run(await asPerson(), on ? "support_access_open" : "support_access_close");
    refresh();
  } catch (error) {
    if (sessionEnded(error)) redirect(await wayBack("/set-support"));
    Sentry.captureException(error);
    return "Couldn't save. Try again.";
  }
}
