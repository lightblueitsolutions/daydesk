"use server";

import { wakeDevices } from "@/lib/wake";
import { change } from "@/modules/settings/server";
import { failed, fingerprint, later, newCode, words } from "@/modules/sign-in/server";
import type { SaveResult } from "@/ui/form";
import { emailCode, type SendTo } from "./code";
import { uninstallPage } from "./uninstall";

const refusals = {
  not_found: { problem: "This request isn't yours to approve." },
  expired: { problem: "This request can't be approved any more. The device has to ask again." },
  too_many_tries: { problem: "Too many codes. Try again in 5 minutes." },
};

/** Approves an uninstall with the code from the approver's email. The device hears it at once, or at its next check-in. */
export async function approveUninstall(request: string, typed: FormData): Promise<SaveResult> {
  const code = words(typed, "code").replaceAll(/\s/g, "");
  if (!/^\d{6}$/.test(code)) return { ok: false, fields: { code: "Enter the 6-digit code." } };
  const tried = await change<number | null>(
    uninstallPage,
    "uninstall_approve",
    { request, code_hash: fingerprint(code) },
    refusals,
  );
  if (!tried.ok) return tried;
  if (tried.answer !== null)
    return {
      ok: false,
      fields: {
        code: tried.answer
          ? `Code incorrect. ${tried.answer} ${tried.answer === 1 ? "try" : "tries"} left.`
          : "This code can't be used any more. Send a new one.",
      },
    };
  later(() => wakeDevices([request]));
  return { ok: true };
}

export async function sendNewCode(request: string): Promise<SaveResult> {
  const code = newCode();
  const sent = await change<SendTo>(
    uninstallPage,
    "uninstall_new_code",
    { request, code_hash: fingerprint(code) },
    refusals,
  );
  if (!sent.ok) return sent;
  try {
    await emailCode(request, sent.answer, code);
    return { ok: true };
  } catch (error) {
    return { ok: false, problem: failed(error, "Couldn't send the code. Try again later.").problem };
  }
}
