import "server-only";

import * as Sentry from "@sentry/nextjs";
import { asPerson, run } from "@/lib/database/clients";
import { within } from "@/lib/within";

type Notice = { id: string; text: string };

/** What DayDesk tells this person at the top of each page. The page never waits long for it, or fails with it. */
export async function getNotices(): Promise<Notice[]> {
  const asked = asPerson()
    .then((person) => run<Notice[]>(person, "notices"))
    .catch((error) => void Sentry.captureException(error));
  return (await within(2_000, asked)) ?? [];
}
