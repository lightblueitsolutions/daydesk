import "server-only";

import * as Sentry from "@sentry/nextjs";
import { asPerson, run, sessionEnded } from "@/lib/database/clients";
import { within } from "@/lib/within";
import type { PrivateTimes } from "./private-time";

/** Where the person's own Private time is on, "ended" when nobody is signed in, and nothing without an answer in time. */
export async function askPrivateTime(): Promise<PrivateTimes | "ended" | undefined> {
  const asked = asPerson()
    .then((person) => run<PrivateTimes>(person, "my_private_time"))
    .catch((error) => {
      if (sessionEnded(error)) return "ended" as const;
      Sentry.captureException(error);
    });
  return within(2_000, asked);
}

/** The same for a page, which never fails with it. */
export async function getPrivateTime(): Promise<PrivateTimes | undefined> {
  const times = await askPrivateTime();
  return times === "ended" ? [] : times;
}
