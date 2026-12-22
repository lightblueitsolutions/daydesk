import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

const fingerprint = (value: string) => createHash("sha256").update(value).digest();

/** True when the request carries the scheduler's key. Always false where no key is set, such as on previews. */
export function hasSchedulerKey(request: Request): boolean {
  const key = process.env.CRON_SECRET;
  const given = request.headers.get("authorization");
  if (!key || !given) return false;
  return timingSafeEqual(fingerprint(given), fingerprint(`Bearer ${key}`));
}
