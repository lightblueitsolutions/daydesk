"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { asPerson, asServer, run, sessionEnded } from "@/lib/database/clients";
import { serverKey } from "@/lib/database/keys";
import { sendNow } from "@/modules/messages/send";
import { handedOverEmail, handoverEmail } from "@/modules/sign-in/emails";
import { failed, fingerprint, later, newCode, wayBack, words } from "@/modules/sign-in/server";
import { tooManyTries } from "@/modules/sign-in/words";
import { getTwoFactor } from "@/modules/two-factor/data";
import type { FormAnswer, SaveResult } from "@/ui/form";

const page = "/set-handover";
type Addressee = { email: string; first_name: string; name: string };
const mailbox = ({ email, first_name }: Addressee) => ({ email, name: first_name });

export async function startHandover(new_owner: string, next_role: string): Promise<SaveResult> {
  if (!serverKey()) return { ok: false, problem: "Handing over doesn't work on preview links." };
  try {
    const { session } = await getTwoFactor(page);
    const codes = { from: newCode(), to: newCode() };
    const started = await run<{ wait_seconds: number; from: Addressee; to: Addressee }>(asServer(), "handover_start", {
      session,
      new_owner,
      next_role,
      from_hash: fingerprint(codes.from),
      to_hash: fingerprint(codes.to),
    });
    if (started.wait_seconds > 0) return { ok: false, problem: tooManyTries(started.wait_seconds) };
    const { from, to } = started;
    await Promise.all([
      sendNow(handoverEmail(mailbox(from), from.name, to.name, codes.from)),
      sendNow(handoverEmail(mailbox(to), from.name, to.name, codes.to)),
    ]);
    refresh();
    return { ok: true };
  } catch (error) {
    if (sessionEnded(error)) redirect(await wayBack(page));
    return { ok: false, problem: failed(error, "Couldn't send the codes. Try again.").problem };
  }
}

type Confirmed =
  | { ok: false; tries_left: number }
  | { ok: true; finished: false }
  | { ok: true; finished: true; from: Addressee; to: Addressee; others: Addressee[] };

export async function confirmHandover(_last: FormAnswer, typed: FormData): Promise<FormAnswer> {
  const code = words(typed, "code").replaceAll(/\s/g, "");
  if (!/^\d{6}$/.test(code)) return { fields: { code: "Enter the 6-digit code." } };
  try {
    const answer = await run<Confirmed>(await asPerson(), "handover_confirm", { typed_code_hash: fingerprint(code) });
    if (!answer.ok && answer.tries_left > 0) {
      const tries = answer.tries_left === 1 ? "try" : "tries";
      return { fields: { code: `Code incorrect. ${answer.tries_left} ${tries} left.` } };
    }
    refresh();
    if (!answer.ok) return { done: "This hand-over is over. Start a new one." };
    if (!answer.finished) return { done: "Confirmed" };
    const { from, to, others } = answer;
    later(() =>
      Promise.all([from, to, ...others].map((one) => sendNow(handedOverEmail(mailbox(one), from.name, to.name)))),
    );
    return {
      done: words(typed, "i_am") === "to" ? "You are the Super Admin now" : `${to.name} is the Super Admin now`,
    };
  } catch (error) {
    if (sessionEnded(error)) redirect(await wayBack(page));
    return failed(error, "Couldn't check the code. Try again.");
  }
}

export async function cancelHandover(): Promise<FormAnswer> {
  try {
    await run(await asPerson(), "handover_cancel");
    refresh();
    return { done: "Hand-over cancelled" };
  } catch (error) {
    if (sessionEnded(error)) redirect(await wayBack(page));
    return failed(error, "Couldn't cancel it. Try again.");
  }
}
