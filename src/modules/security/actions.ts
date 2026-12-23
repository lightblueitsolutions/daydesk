"use server";

import * as Sentry from "@sentry/nextjs";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { asPerson, run, sessionEnded } from "@/lib/database/clients";
import { stepPage, steps } from "@/modules/sign-in/addresses";
import { failed, wayBack, words } from "@/modules/sign-in/server";
import type { FormAnswer, SaveResult } from "@/ui/form";

const page = "/set-security";

export async function saveRoleTwoFactor(role: string, from: string, typed: FormData): Promise<SaveResult> {
  const days = words(typed, "days");
  if (!/^\d{1,2}$/.test(days) || Number(days) > 30) {
    return { ok: false, fields: { days: "Use a number from 0 to 30." } };
  }
  const app = typed.has("app");
  const email = typed.has("email");
  if (!app && !email) return { ok: false, problem: "Tick at least one way to get a code." };
  try {
    const refused = await run<"second_step_needed" | "set_up_first" | null>(await asPerson(), "role_two_factor_save", {
      role_id: role,
      choice: words(typed, "choice"),
      app,
      email,
      days: Number(days),
      may_turn_off: typed.has("may_turn_off"),
      grace: Number(words(typed, "grace")),
    });
    if (refused === "second_step_needed") redirect(stepPage(steps.code, { next: from }));
    if (refused) {
      return { ok: false, problem: "Set up your own two-factor first, in My profile. Then nobody is locked out." };
    }
    refresh();
    return { ok: true };
  } catch (error) {
    if (sessionEnded(error)) redirect(await wayBack(from));
    return { ok: false, problem: failed(error, "Couldn't save. Try again.").problem };
  }
}

/** Answers what went wrong, or nothing. */
export async function saveWrongPasswordEmail(send: boolean): Promise<string | undefined> {
  try {
    await run(await asPerson(), "wrong_password_email_save", { send });
    refresh();
  } catch (error) {
    if (sessionEnded(error)) redirect(await wayBack(page));
    Sentry.captureException(error);
    return "Couldn't save. Try again.";
  }
}

export async function saveAutoSignOut(_last: FormAnswer, typed: FormData): Promise<FormAnswer> {
  const at = words(typed, "at");
  const asTyped = { at };
  if (at && !/^([01]\d|2[0-3]):[0-5]\d$/.test(at))
    return { fields: { at: "Enter a time, such as 23:30." }, typed: asTyped };
  try {
    await run(await asPerson(), "auto_sign_out_save", {
      after_hours: Number(words(typed, "hours")),
      at_time: at || null,
    });
    refresh();
    return { done: "Automatic sign-out saved" };
  } catch (error) {
    if (sessionEnded(error)) redirect(await wayBack(page));
    return failed(error, "Couldn't save. Try again.", asTyped);
  }
}
