import { createDecipheriv, createECDH, hkdfSync, randomBytes, randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { pushAddress } from "./stand-ins";

type Told = { title: string; body: string; link: string; tag: string };

/** A browser of the tests, whose own message service is the stand-in. No real one can be reached from here. */
export async function pushBrowser(page: Page, { gone = false } = {}) {
  const pair = createECDH("prime256v1");
  pair.generateKeys();
  const secret = randomBytes(16);
  const path = `/${gone ? "gone" : "here"}/${randomUUID()}`;
  await page.context().grantPermissions(["notifications"]);
  await page.context().addInitScript(
    (subscription) => {
      PushManager.prototype.subscribe = async () => ({ toJSON: () => subscription }) as unknown as PushSubscription;
      PushManager.prototype.getSubscription = async () => null;
    },
    {
      endpoint: pushAddress + path,
      keys: { p256dh: pair.getPublicKey("base64url"), auth: secret.toString("base64url") },
    },
  );
  /** What arrived, opened with the browser's own keys, the oldest first (RFC 8291). */
  const told = async (): Promise<Told[]> => {
    const all = (await (await fetch(pushAddress)).json()) as { path: string; body: string }[];
    return all.filter((one) => one.path === path).map(({ body }) => open(Buffer.from(body, "base64")));
  };
  const open = (body: Buffer): Told => {
    const salt = body.subarray(0, 16);
    const senderEnd = 21 + body[20]!;
    const sender = body.subarray(21, senderEnd);
    const both = Buffer.concat([Buffer.from("WebPush: info\0"), pair.getPublicKey(), sender]);
    const shared = Buffer.from(hkdfSync("sha256", pair.computeSecret(sender), secret, both, 32));
    const part = (about: string, size: number) =>
      Buffer.from(hkdfSync("sha256", shared, salt, Buffer.from(`Content-Encoding: ${about}\0`), size));
    const lock = createDecipheriv("aes-128-gcm", part("aes128gcm", 16), part("nonce", 12));
    lock.setAuthTag(body.subarray(-16));
    const plain = Buffer.concat([lock.update(body.subarray(senderEnd, -16)), lock.final()]);
    return JSON.parse(plain.subarray(0, plain.lastIndexOf(2)).toString());
  };
  return { told };
}
