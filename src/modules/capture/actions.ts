"use server";

import { change } from "@/modules/settings/server";
import { words } from "@/modules/sign-in/server";
import type { SaveResult } from "@/ui/form";
import type { Level } from "./capture";

const page = "/mon-capture";
const own = { own_monitoring: { problem: "You can't change your own monitoring settings." } };

/** Changes a setting, or adds one. The devices hear of it at their next check-in. */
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

/** Sound of the computer in live view, for views that start from now on. */
export async function saveLiveSound(isOn: boolean): Promise<SaveResult> {
  return change(page, "live_sound_save", { is_on: isOn });
}

/** Whether what is copied, or where devices are, is logged from now on. */
export async function saveLogSwitch(log: "clipboard" | "location", isOn: boolean): Promise<SaveResult> {
  return change(page, "log_switch_save", { log, is_on: isOn });
}

export async function removeCapture(level: Level, target: string): Promise<SaveResult> {
  return change(page, "capture_remove", { level, target }, own);
}
