import type { Delivery } from "@/modules/messages/data";

const sent = (at: string, event: string, channel: Delivery["channel"], to: string): Delivery => ({
  at: `2026-12-${at}:00+05:30`,
  event,
  channel,
  to,
  result: "sent",
  reason: null,
});

/** The prototype's delivery log. */
export const demoDeliveries: { found: number; rows: Delivery[] } = {
  found: 8,
  rows: [
    sent("22T10:41", "rule.RL-02", "push", "Faizal Rahman"),
    sent("22T10:41", "rule.RL-02", "email", "Faizal Rahman"),
    sent("22T09:58", "timesheet.decided", "push", "Karthik Iyer"),
    sent("22T09:12", "alert.raised", "email", "Rahul Nair"),
    sent("21T18:40", "digest.daily", "email", "Arjun Menon"),
    { ...sent("21T16:20", "rule.RL-04", "push", "Divya Nair"), result: "not_allowed" },
    sent("21T15:02", "rule.RL-01", "email", "Rahul Nair"),
    { ...sent("21T11:05", "user.invited", "email", "new joiner"), result: "failed" },
  ],
};
