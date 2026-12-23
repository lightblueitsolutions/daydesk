import "server-only";

import { cache } from "react";
import { asPerson, run } from "@/lib/database/clients";
import type { Step } from "./steps";

/** Which steps are done. Asked once for a whole page. Only for people who may change the masters. */
export const getChecklist = cache(async () => run<Record<Step, boolean>>(await asPerson(), "checklist"));

export async function countStepsLeft() {
  // Without an answer the menu shows no number. The page of the checklist says so itself.
  const done = await getChecklist().catch(() => undefined);
  return done ? Object.values(done).filter((is) => !is).length : 0;
}
