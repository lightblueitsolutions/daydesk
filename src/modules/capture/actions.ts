"use server";

import { change } from "@/modules/settings/server";
import { words } from "@/modules/sign-in/server";
import type { SaveResult } from "@/ui/form";
import type { Level } from "./capture";

const page = "/mon-capture";
const own = { own_monitoring: { problem: "You can't change your own monitoring settings." } };

/** Changes a setting, or adds one. The PCs hear of it at their next check-in. */
export async function saveCapture(typed: FormData, adding: boolean): Promise<SaveResult> {
  return change(
    page,
    "capture_save",
    {
      level: words(typed, "level"),
      target: words(typed, "target"),
      shot_minutes: Number(words(typed, "minutes")) || null,
      blur: typed.has("blur"),
      shots_off: typed.has("off"),
      adding,
    },
    {
      ...own,
      duplicate: { fields: { who: "Someone else has just added a setting here. Reload the page to change it." } },
      "invalid: minutes": { fields: { minutes: "Pick how often." } },
    },
  );
}

export async function removeCapture(level: Level, target: string): Promise<SaveResult> {
  return change(page, "capture_remove", { level, target }, own);
}
