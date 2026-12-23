import "server-only";

import * as Sentry from "@sentry/nextjs";
import { asServer, run } from "@/lib/database/clients";
import { sendEmail } from "@/lib/email";
import { uninstallCodeEmail } from "@/modules/sign-in/emails";
import { fingerprint, newCode } from "@/modules/sign-in/server";

export type SendTo = { email: string; first_name: string; pc: string; company: string };

/** Emails a code for one request. When it can't leave, the request says so. */
export async function emailCode(request: string, { email, first_name, pc, company }: SendTo, code: string) {
  try {
    await sendEmail(uninstallCodeEmail({ email, name: first_name }, pc, company, code));
  } catch (error) {
    await run(asServer(), "uninstall_code_unsent", { request });
    throw error;
  }
}

/** Emails the approver a code, just after a PC asked. Answers whether it left. */
export async function sendCodeAfter(request: string) {
  const code = newCode();
  try {
    const to = await run<SendTo | null>(asServer(), "uninstall_code_send", { request, code_hash: fingerprint(code) });
    if (to) await emailCode(request, to, code);
    return to !== null;
  } catch (error) {
    Sentry.captureException(error);
    return false;
  }
}
