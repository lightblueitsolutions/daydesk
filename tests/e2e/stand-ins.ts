/** Made-up settings for the automatic tests. None of them opens anything real. */
export const errorCollectorPort = 4318;
export const errorCollectorDsn = `http://public@127.0.0.1:${errorCollectorPort}/1`;
export const testCronSecret = "stand-in";
export const emailPort = 4319;
export const emailAddress = `http://127.0.0.1:${emailPort}/v1.1/email`;
export const sitePort = 3100;
/** The same site without the server key, as a preview link has it. */
export const previewPort = 3101;
/** 32 bytes that are the same in every test, in the form TOTP_ENCRYPTION_KEY has. */
export const testAuthenticatorKey = Buffer.alloc(32, "stand-in").toString("base64");
