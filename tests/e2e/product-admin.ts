import { createHash, createHmac, randomBytes, randomInt, randomUUID } from "node:crypto";
import type { BrowserContext, Page } from "@playwright/test";
import { encryptSecret, newSecret } from "../../src/lib/two-factor";
import { makeSignIn, sql } from "./people";
import { sitePort, testAuthenticatorKey } from "./stand-ins";

process.env.TOTP_ENCRYPTION_KEY = testAuthenticatorKey;

export const consoleHost = `product.admin.console.localhost:${sitePort}`;
export const consoleSite = `http://${consoleHost}`;
export const fingerprint = (text: string) => createHash("sha256").update(text).digest("hex");

/** What an authenticator app shows now (RFC 6238). */
export function appCode(secret: string) {
  const bits = [...secret].map((letter) =>
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(letter).toString(2).padStart(5, "0"),
  );
  const key = Buffer.from(
    bits
      .join("")
      .match(/.{8}/g)!
      .map((byte) => parseInt(byte, 2)),
  );
  const step = Buffer.alloc(8);
  step.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac("sha1", key).update(step).digest();
  return String((digest.readUInt32BE(digest.at(-1)! & 15) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

export type ProductAdmin = Awaited<ReturnType<typeof newProductAdmin>>;

/** A made-up Product Admin with the usual test password and an authenticator app. */
export async function newProductAdmin(name = "Asha Varghese") {
  const id = randomUUID();
  const secret = newSecret();
  const email = `admin.${randomInt(1e8)}@mail.test`;
  await sql(
    `insert into public.platform_admins (id, name, email, auth_user_id, authenticator_secret, state)
     values ($1, $2, $3, $4, $5, 'active')`,
    [id, name, email, await makeSignIn(), encryptSecret(secret, id)],
  );
  return {
    id,
    name,
    email,
    /** A code that works now, even when the last one was used a moment ago. */
    code: async () => {
      await sql("update public.platform_admins set authenticator_step = 0 where id = $1", [id]);
      return appCode(secret);
    },
  };
}

export const productId = async () =>
  (await sql<{ product_id: string }>("select product_id from public.product_identity"))[0]!.product_id;

/** Opens the console as someone who has just signed in, or whose last authenticator code is some minutes old. */
export async function signedIn(context: BrowserContext, admin: ProductAdmin, codeAge = 0) {
  const token = randomBytes(32).toString("base64url");
  await sql(
    `insert into public.platform_sessions (admin_id, token_hash, second_step_at)
     values ($1, $2, now() - make_interval(mins => $3))`,
    [admin.id, fingerprint(token), codeAge],
  );
  await context.addCookies([
    { name: "__Host-daydesk-console", value: token, url: `https://${consoleHost}`, secure: true, httpOnly: true },
  ]);
}

/** The part of a customer's page that opens under these words. */
export const part = (page: Page, words: string) =>
  page.locator("details").filter({ has: page.locator("summary", { hasText: words }) });
