import "server-only";

import * as Sentry from "@sentry/nextjs";
import { asServer, run } from "@/lib/database/clients";
import { sendDirect } from "@/modules/messages/send";
import { fingerprint, newCode } from "@/modules/sign-in/server";

export type SendTo = { email: string; first_name: string; device: string; company: string };

/** Emails a code for one request. When it can't leave, the request says so. */
export async function emailCode(request: string, { email, first_name, device, company }: SendTo, code: string) {
  try {
    await sendDirect({
      event: "uninstall.code",
      to: { email, name: first_name },
      values: { device_name: device, company_name: company, code, code_expiry: "10 minutes" },
    });
  } catch (error) {
    await run(asServer(), "uninstall_code_unsent", { request });
    throw error;
  }
}

/** Emails the approver a code, just after a device asked. Answers whether it left. */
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
