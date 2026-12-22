import "server-only";

import { appReady, decryptSecret, stepOfCode } from "@/lib/two-factor";
import { tooManyTries } from "@/modules/sign-in/words";
import { backupCodeEmail, lockedEmail, type Told } from "./emails";
import { ask, fingerprint, tell, type Visit } from "./visit";

/** Tells every Product Admin when a sign-in was just locked. Answers whether it was. */
export function tellOfLock(people: Told[]) {
  if (people.length) tell(people.map(lockedEmail));
  return people.length > 0;
}

/** Writes down that a step failed. The fifth time locks the account and tells every Product Admin. */
export async function failed(visit: Visit, step: "details" | "authenticator", who: { email?: string; token?: string }) {
  const people = await ask<Told[]>("console_sign_in_failed", {
    step,
    typed_email: who.email ?? null,
    token_hash: who.token ?? null,
    from_ip: visit.from_ip,
    device: visit.device,
  });
  return tellOfLock(people);
}

export type SecondStep = "right" | "wrong" | "over" | { wait: string };

/** Checks an authenticator code or a backup code, for a sign-in on its way or for a session that needs a fresh one. */
export async function secondStep(visit: Visit, token: string): Promise<SecondStep> {
  const { from_ip, device } = visit;
  const code = (visit.typed.code ?? "").replace(/[\s-]/g, "").toLowerCase();
  const locked = { wait: tooManyTries(1800) };
  // A backup code has 10 characters, so 6 digits always come from the app.
  if (code.length === 10) {
    const used = await ask<{ ok: boolean; wait_seconds: number; tell: Told[] } | null>("console_backup_code_use", {
      token_hash: token,
      typed_code_hash: fingerprint(code),
      from_ip,
      device,
    });
    if (!used) return "over";
    if (used.wait_seconds) return { wait: tooManyTries(used.wait_seconds) };
    if (used.ok) {
      tell(used.tell.map(backupCodeEmail));
      return "right";
    }
    return tellOfLock(used.tell) ? locked : "wrong";
  }
  if (!appReady()) throw new Error("TOTP_ENCRYPTION_KEY is missing");
  const start = await ask<{ admin_id: string; secret: string | null; wait_seconds: number } | null>(
    "console_authenticator_start",
    { token_hash: token, from_ip },
  );
  if (!start) return "over";
  if (!start.secret) return { wait: tooManyTries(start.wait_seconds) };
  const time_step = stepOfCode(decryptSecret(start.secret, start.admin_id), code);
  const right =
    time_step !== null &&
    (await ask<boolean>("console_authenticator_right", { token_hash: token, time_step, from_ip, device }));
  if (right) return "right";
  return (await failed(visit, "authenticator", { token })) ? locked : "wrong";
}
