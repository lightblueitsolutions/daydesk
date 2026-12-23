"use server";

import { recipientsFrom } from "@/modules/email-box/chosen";
import { change } from "@/modules/settings/server";
import type { SaveResult } from "@/ui/form";
import { schedulesPage } from "./reports";

/** `id` is new for each time the pop-up opens, so a schedule that is sent twice is made once. */
export async function saveSchedule(id: string, typed: FormData): Promise<SaveResult> {
  const recipients = recipientsFrom(typed, "to", "Add at least one person or email address.");
  if ("problem" in recipients) return { ok: false, fields: { to: recipients.problem } };
  return change(
    schedulesPage,
    "schedule_save",
    { id, report: typed.get("report"), repeats: typed.get("repeats"), format: typed.get("format"), recipients },
    {
      "invalid: to": {
        fields: { to: "Someone here has left, or an address isn't right. 20 people and addresses is the most." },
      },
      "invalid: report": { fields: { report: "You can't open this report any more. Pick another." } },
      too_many: { problem: "You have 20 scheduled reports, which is the most. Remove one first." },
    },
    "Couldn't schedule the report. Try again.",
  );
}

export const removeSchedule = async (id: string): Promise<SaveResult> =>
  change(schedulesPage, "schedule_remove", { id });
