import "server-only";

import * as Sentry from "@sentry/nextjs";
import { asPerson, run, sessionEnded } from "@/lib/database/clients";
import { within } from "@/lib/within";
import type { Bell } from "./bell";

/** What DayDesk told the person who is signed in, "ended" when nobody is, and nothing when there was no answer in time. */
export async function askBell(): Promise<Bell | "ended" | undefined> {
  const asked = asPerson()
    .then((person) => run<Bell>(person, "bell"))
    .catch((error) => {
      if (sessionEnded(error)) return "ended" as const;
      Sentry.captureException(error);
    });
  return within(2_000, asked);
}

/** The same for a page, which never fails with the bell. It then keeps what it showed before. */
export async function getBell(): Promise<Bell | undefined> {
  const bell = await askBell();
  return bell === "ended" ? undefined : bell;
}
