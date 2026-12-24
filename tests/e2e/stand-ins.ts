import { createECDH } from "node:crypto";

/** Made-up settings for the automatic tests. None of them opens anything real. */
export const errorCollectorPort = 4318;
export const errorCollectorDsn = `http://public@127.0.0.1:${errorCollectorPort}/1`;
export const testCronSecret = "stand-in";
export const emailPort = 4319;
export const emailAddress = `http://127.0.0.1:${emailPort}/v1.1/email`;
export const fileStorePort = 4320;
/** The stand-in for the private file store. Its two pairs of keys do what the real pairs may do. */
export const fileStore = {
  FILE_STORE_ADDRESS: `http://127.0.0.1:${fileStorePort}`,
  CLOUDFLARE_R2_BUCKET: "files",
  CLOUDFLARE_R2_ACCESS_KEY_ID: "everyday",
  CLOUDFLARE_R2_SECRET_ACCESS_KEY: "stand-in",
  CLOUDFLARE_R2_CLEANUP_ACCESS_KEY_ID: "clean-up",
  CLOUDFLARE_R2_CLEANUP_SECRET_ACCESS_KEY: "stand-in too",
};
export const sitePort = 3100;
/** The same site without the server key, as a preview link has it. */
export const previewPort = 3101;
/** 32 bytes that are the same in every test, in the form TOTP_ENCRYPTION_KEY has. */
export const testAuthenticatorKey = Buffer.alloc(32, "stand-in").toString("base64");

/** The stand-in for the releases of the Windows program. */
export const programPort = 4322;
export const programReleases = `http://127.0.0.1:${programPort}/releases`;

export const pushPort = 4321;
export const pushAddress = `http://127.0.0.1:${pushPort}`;
/** A made-up pair for browser messages, worked out here so that no key stands in the repository. */
const pair = createECDH("prime256v1");
pair.setPrivateKey(Buffer.alloc(32, "stand-in"));
export const pushKeys = {
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: pair.getPublicKey("base64url"),
  VAPID_PRIVATE_KEY: pair.getPrivateKey("base64url"),
};

/** A copy of the site that asks Cloudflare whether a person signs in. The other two have no keys for it. */
export const captchaSitePort = 3102;
export const captchaPort = 4323;
export const captcha = {
  NEXT_PUBLIC_CLOUDFLARE_TURNSTILE_SITE_KEY: "stand-in",
  CLOUDFLARE_TURNSTILE_SECRET_KEY: "stand-in secret",
  TURNSTILE_ADDRESS: `http://127.0.0.1:${captchaPort}/siteverify`,
};
