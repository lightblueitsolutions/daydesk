"use server";

import { change } from "@/modules/settings/server";
import type { SaveResult } from "@/ui/form";
import { messageNames, type Channel, type Message, type Wording } from "./events";

const list = "/set-templates";
const notifications = "/set-notifications";

export const switchChannel = async (channel: Channel, is_on: boolean): Promise<SaveResult> =>
  change(list, "channel_switch", { channel, is_on });

/** What a company typed for one event. `null` goes back to DayDesk's own words. */
export type Typed = {
  wording: Partial<Record<Message, (Wording & { dlt_id?: string }) | null>>;
  is_on: Partial<Record<Message, boolean>>;
};
export async function saveWording(event: string, { wording, is_on }: Typed): Promise<SaveResult> {
  const names = {
    ...messageNames,
    push: "push notification",
    email: "email",
    push_employee: "push notification to the employee",
  };
  const known = Object.entries(names).flatMap(([channel, name]) =>
    ["title", "body", "dlt_id"].map((box) => [
      `invalid: ${channel}.${box}`,
      {
        problem: `The ${name} is empty or too long.`,
      },
    ]),
  );
  return change(`/tpl-${event}`, "template_message_save", { event, wording, is_on }, Object.fromEntries(known));
}

export const resetWording = async (event: string): Promise<SaveResult> =>
  change(`/tpl-${event}`, "template_message_reset", { event });

export const switchAlertRule = async (type: string, is_on: boolean): Promise<SaveResult> =>
  change(notifications, "alert_rule_switch", { type, is_on });

export const switchWorkPush = async (is_on: boolean): Promise<SaveResult> =>
  change(notifications, "work_push_save", { is_on });
