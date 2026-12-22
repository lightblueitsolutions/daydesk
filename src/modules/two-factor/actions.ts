"use server";

import * as Sentry from "@sentry/nextjs";
import { refresh } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { asPerson, asServer, refusedWith, run } from "@/lib/database/clients";
import { sendEmail } from "@/lib/email";
import { appReady, decryptSecret, newBackupCodes, stepOfCode } from "@/lib/two-factor";
import { landing, stepPage, steps } from "@/modules/sign-in/addresses";
import { backupCodeEmail } from "@/modules/sign-in/emails";
import {
  arrive,
  failed,
  fingerprint,
  later,
  newComputer,
  sendSecondStep,
  stepCaller,
  words,
  type Person,
} from "@/modules/sign-in/server";
import { tooManyTries, wrongCode } from "@/modules/sign-in/words";
import type { FormAnswer } from "@/ui/form";
import { getTwoFactor, type TwoFactor } from "./data";

export type StepAnswer = FormAnswer & { sent?: boolean; codes?: string[] };
type Tried = { ok: boolean; tries_left: number; wait_seconds: number };

const wrong = ({ tries_left, wait_seconds }: Pick<Tried, "tries_left" | "wait_seconds">): StepAnswer =>
  wait_seconds > 0 || tries_left === 0
    ? { sent: true, problem: tooManyTries(wait_seconds || 900) }
    : { sent: true, fields: { code: wrongCode(tries_left) } };

const sixDigits = (typed: FormData) => {
  const code = words(typed, "code").replaceAll(/\s/g, "");
  return /^\d{6}$/.test(code) ? code : undefined;
};
const needsSixDigits: StepAnswer = { sent: true, fields: { code: "Enter the 6-digit code." } };

/** The second step of a sign-in. The same page also asks someone who is in already for a fresh code. */
export async function verifyStep(_last: StepAnswer, typed: FormData): Promise<StepAnswer> {
  try {
    const person = await asPerson();
    const mine = await getTwoFactor(words(typed, "next"));
    if (words(typed, "step") === "send") {
      later(() => sendSecondStep(person, mine.session));
      return { sent: true };
    }
    const computer = mine.remember_days > 0 && words(typed, "remember") ? newComputer(mine.remember_days) : undefined;
    const answer = await (words(typed, "by") === "backup"
      ? checkBackupCode(mine, words(typed, "code"))
      : mine.method === "app"
        ? checkAppCode(mine, sixDigits(typed), computer?.fingerprint)
        : checkEmailedCode(mine, sixDigits(typed), computer?.fingerprint));
    if (answer) return answer;
    await computer?.keep();
    return await goOn(person, mine, typed);
  } catch (error) {
    return { sent: true, ...failed(error, "Couldn't check the code. Try again.") };
  }
}

async function goOn(person: Person, mine: TwoFactor, typed: FormData): Promise<never> {
  const next = words(typed, "next");
  if (words(typed, "then") === "set-up") redirect(stepPage(steps.setUp, { next }));
  if (!mine.second_step) redirect(landing(next));
  return arrive(person, { next, site: words(typed, "site") });
}

async function checkAppCode(mine: TwoFactor, code: string | undefined, computer_hash: string | null = null) {
  if (!code) return needsSixDigits;
  if (!appReady()) return { problem: "Authenticator apps don't work on preview links." };
  const server = asServer();
  const start = await run<Omit<Tried, "ok"> & { secret: string | null; user_id: string }>(
    server,
    "two_factor_app_start",
    { session: mine.session },
  );
  if (!start.secret) return wrong(start);
  const code_step = stepOfCode(decryptSecret(start.secret, start.user_id), code);
  const right = await run<boolean>(server, "two_factor_app_finish", {
    session: mine.session,
    code_step,
    computer_hash,
  });
  return right ? undefined : wrong(start);
}

async function checkEmailedCode(mine: TwoFactor, code: string | undefined, computer_hash: string | null = null) {
  if (!code) return needsSixDigits;
  const tried = await run<Tried>(await stepCaller(), "two_factor_code_use", {
    session: mine.session,
    typed_code_hash: fingerprint(code),
    computer_hash,
  });
  return tried.ok ? undefined : wrong(tried);
}

/** People copy these from paper, so capitals, spaces and the line in the middle don't matter. */
const plain = (code: string) => code.toLowerCase().replaceAll(/[^a-z0-9]/g, "");

async function checkBackupCode(mine: TwoFactor, code: string) {
  if (!plain(code)) return { fields: { code: "Enter one of your backup codes." } };
  const tried = await run<Tried & { email: string; first_name: string; left: number }>(asServer(), "backup_code_use", {
    session: mine.session,
    typed_code_hash: fingerprint(plain(code)),
  });
  if (!tried.ok) return wrong(tried);
  later(() => sendEmail(backupCodeEmail({ email: tried.email, name: tried.first_name }, tried.left)));
}

/** Sets two-factor up, or changes how it is done. Nothing is kept until one code was right. */
export async function setUpStep(last: StepAnswer, typed: FormData): Promise<StepAnswer> {
  const next = words(typed, "next");
  try {
    const person = await asPerson();
    if (words(typed, "step") === "finish") {
      // The codes are kept only as fingerprints and won't show again, so the person says that they have them.
      if (!words(typed, "saved")) return { codes: last.codes, problem: "Tick the box once you have saved them." };
      return await arrive(person, { next, site: words(typed, "site") });
    }
    const mine = await getTwoFactor(next);
    const byEmail = words(typed, "by") === "email";
    if (byEmail && words(typed, "step") === "send") {
      later(() => sendSecondStep(person, mine.session));
      return { sent: true };
    }
    const code = sixDigits(typed);
    if (!code) return needsSixDigits;
    const saved = await (byEmail ? saveEmail(mine, code) : saveApp(mine, code, words(typed, "secret")));
    if (!("backup_codes" in saved)) return saved;
    if (saved.backup_codes) return { codes: await makeBackupCodes(mine) };
    if (!mine.second_step) redirect(landing(next));
    return await arrive(person, { next, site: words(typed, "site") });
  } catch (error) {
    if (refusedWith(error, "second_step_needed")) redirect(stepPage(steps.code, { next, then: "set-up" }));
    return { sent: true, ...failed(error, "Couldn't save. Try again.") };
  }
}

type Saved = { ok: true; backup_codes: boolean };

async function saveApp(mine: TwoFactor, code: string, locked: string): Promise<Saved | StepAnswer> {
  // The page carried the secret, locked to this person, because it isn't kept before it has worked once.
  const code_step = stepOfCode(decryptSecret(locked, mine.user_id), code);
  if (code_step === null) return { fields: { code: "Code incorrect. Enter the code that the app shows now." } };
  return run<Saved>(asServer(), "two_factor_save", {
    session: mine.session,
    new_kind: "app",
    new_secret: locked,
    code_step,
    typed_code_hash: null,
  });
}

async function saveEmail(mine: TwoFactor, code: string): Promise<Saved | StepAnswer> {
  const saved = await run<Saved | (Tried & { ok: false })>(await stepCaller(), "two_factor_save", {
    session: mine.session,
    new_kind: "email",
    new_secret: null,
    code_step: null,
    typed_code_hash: fingerprint(code),
  });
  return saved.ok ? saved : wrong(saved);
}

async function makeBackupCodes(mine: TwoFactor) {
  const codes = newBackupCodes();
  await run(asServer(), "backup_codes_save", { session: mine.session, code_hashes: codes.map(fingerprint) });
  return codes;
}

/** For My profile. The old codes stop working. */
export async function renewBackupCodes(): Promise<string[]> {
  const mine = await getTwoFactor("/me-profile");
  try {
    const codes = await makeBackupCodes(mine);
    refresh();
    return codes;
  } catch (error) {
    if (refusedWith(error, "second_step_needed")) redirect(stepPage(steps.code, { next: "/me-profile" }));
    throw error;
  }
}

/** Answers what went wrong, or nothing. */
export async function switchTwoFactorOff(): Promise<string | undefined> {
  try {
    const refused = await run<string | null>(await asPerson(), "two_factor_off");
    if (refused === "second_step_needed") redirect(stepPage(steps.code, { next: "/me-profile" }));
    if (refused) redirect(landing("/me-profile"));
    refresh();
  } catch (error) {
    unstable_rethrow(error);
    Sentry.captureException(error);
    return "Couldn't switch it off. Try again.";
  }
}
