"use client";

import { unstable_rethrow } from "next/navigation";
import { useTransition } from "react";
import type { SaveResult } from "./form";
import { showToast } from "./toast";

/** For a control that saves as soon as it changes. It rests meanwhile, and a short message says how it went.
 * `showNow` shows the choice while it is on its way. */
export function useSaving() {
  const [saving, start] = useTransition();
  const save = (work: () => Promise<SaveResult>, done: string, showNow?: () => void) =>
    start(async () => {
      showNow?.();
      const result = await work().catch((error): SaveResult => {
        // Moving to the sign-in page also arrives here.
        unstable_rethrow(error);
        return { ok: false, problem: "Couldn't save. Try again." };
      });
      showToast(result.ok ? (result.done ?? done) : (result.problem ?? "Couldn't save. Try again."));
    });
  return [saving, save] as const;
}
