"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { asPerson, refusedWith, run, sessionEnded } from "@/lib/database/clients";
import { failed, wayBack } from "@/modules/sign-in/server";
import type { SaveResult } from "@/ui/form";
import { seatsTyped } from "./plan";

/** The pop-up makes the request's id, so pressing twice, or again after a lost answer, asks only once. */
export async function requestSeats(request: string, typed: FormData): Promise<SaveResult> {
  const seats = { pcs: seatsTyped(typed, "pcs"), work: seatsTyped(typed, "work") };
  const wrong = Object.entries(seats).filter(([, number]) => number === undefined);
  if (wrong.length) {
    const words = "Enter a whole number from 0 to 10,000.";
    return { ok: false, fields: Object.fromEntries(wrong.map(([name]) => [name, words])) };
  }
  if (!seats.pcs && !seats.work) {
    return { ok: false, fields: { [typed.has("pcs") ? "pcs" : "work"]: "Ask for at least one seat." } };
  }
  try {
    await run(await asPerson(), "seats_request", {
      request_id: request,
      pc_seats: seats.pcs,
      work_seats: seats.work,
    });
    refresh();
    return { ok: true };
  } catch (error) {
    if (sessionEnded(error)) redirect(await wayBack("/set-subscription"));
    if (refusedWith(error, "limit_reached")) {
      return { ok: false, problem: "5 requests are waiting already. DayDesk has to answer them first." };
    }
    return { ok: false, problem: failed(error, "Couldn't send the request. Try again.").problem };
  }
}
