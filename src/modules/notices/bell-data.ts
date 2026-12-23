import "server-only";

import * as Sentry from "@sentry/nextjs";
import { asPerson, run } from "@/lib/database/clients";
import { within } from "@/lib/within";
import { emptyBell, type Bell } from "./bell";

/** What DayDesk told the person who is signed in. A page never waits long for it, or fails with it. */
export async function getBell(): Promise<Bell> {
  const asked = asPerson()
    .then((person) => run<Bell>(person, "bell"))
    .catch((error) => void Sentry.captureException(error));
  return (await within(2_000, asked)) ?? emptyBell;
}
