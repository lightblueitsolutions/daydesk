"use server";

import { change } from "@/modules/settings/server";
import { words } from "@/modules/sign-in/server";
import type { SaveResult } from "@/ui/form";
import { alertRulesPage, alertsPage, limitBox, myAlertsPage } from "./alerts";

const decided = { changed: { problem: "Someone else has already dealt with this. Reload the page." } };

export const silenceToday = async (location: string): Promise<SaveResult> =>
  change(alertsPage, "alerts_silence_today", { location });
export const undoSilence = async (location: string): Promise<SaveResult> =>
  change(alertsPage, "alerts_silence_undo", { location });

export const resolveAlert = async (alert: string): Promise<SaveResult> =>
  change(alertsPage, "alert_review", { alert, resolve: true }, decided);

export async function addNote(alert: string, typed: FormData): Promise<SaveResult> {
  const note = words(typed, "note");
  if (!note) return { ok: false, fields: { note: "Write a note first." } };
  return change(
    alertsPage,
    "alert_review",
    { alert, note },
    {
      "invalid: note": { fields: { note: "Use at most 500 letters." } },
      limit_reached: { problem: "This alert has 50 notes. No more can be added." },
    },
  );
}

export const decideDispute = async (dispute: string, accept: boolean): Promise<SaveResult> =>
  change(alertsPage, "dispute_decide", { dispute, accept }, decided);

export async function sendDispute(alert: string, typed: FormData): Promise<SaveResult> {
  const comment = words(typed, "comment");
  if (!comment) return { ok: false, fields: { comment: "Write a short reason." } };
  return change(
    myAlertsPage,
    "dispute_open",
    { alert, comment },
    {
      "invalid: comment": { fields: { comment: "Use at most 500 letters." } },
      already_added: { problem: "You have already disputed this alert." },
    },
    "Couldn't send your dispute. Try again.",
  );
}

export async function saveAlertRule(type: string, typed: FormData): Promise<SaveResult> {
  const limit = words(typed, "limit");
  return change(
    alertRulesPage,
    "alert_rule_save",
    {
      type,
      changes: {
        ...(limitBox(type) && { limit: /^\d{1,4}$/.test(limit) ? Number(limit) : null }),
        send_to: ["manager", "admin", "super_admin"].filter((role) => typed.has(role)),
        delivery: words(typed, "delivery"),
      },
    },
    {
      "invalid: limit": { fields: { limit: "Enter a number between the two that are shown." } },
      "invalid: send_to": { problem: "Choose at least one role." },
    },
  );
}

export const switchAlert = async (type: string, is_on: boolean): Promise<SaveResult> =>
  change(alertRulesPage, "alert_rule_switch", { type, is_on });
