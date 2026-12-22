/** Two-factor without a person or a company in it: authenticator codes, their secrets, backup codes and the QR code. */
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { encode } from "uqr";

const base32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const secondsPerCode = 30;

function bytesOf(secret: string): Buffer {
  const bits = [...secret].map((letter) => base32.indexOf(letter).toString(2).padStart(5, "0")).join("");
  return Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)));
}

/** A new secret, in the letters that authenticator apps read. */
export const newSecret = () => Array.from(randomBytes(32), (byte) => base32[byte % 32]).join("");

/** The code of one 30-second step (RFC 6238). */
export function codeAt(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", bytesOf(secret)).update(counter).digest();
  const number = digest.readUInt32BE(digest.at(-1)! & 15) & 0x7fffffff;
  return String(number % 1_000_000).padStart(6, "0");
}

/**
 * The 30-second step that a typed code belongs to, or null when it is wrong. A clock may be one step early or late.
 * Keep the step, and next time accept only a later one, so that nobody can use a code twice.
 */
export function stepOfCode(secret: string, code: string, now = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const current = Math.floor(now / 1000 / secondsPerCode);
  const steps = [current - 1, current, current + 1].filter((step) => step >= 0);
  return steps.find((step) => timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(code))) ?? null;
}

/** What the QR code holds. */
export const appLink = (secret: string, account: string, issuer = "DayDesk") =>
  `otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}?${new URLSearchParams({ secret, issuer })}`;

function key(): Buffer | undefined {
  const bytes = Buffer.from(process.env.TOTP_ENCRYPTION_KEY ?? "", "base64");
  return bytes.length === 32 ? bytes : undefined;
}

/** False where the key isn't, such as preview links. An authenticator app can't be set up or checked there. */
export const appReady = () => key() !== undefined;

function keyOrStop(): Buffer {
  const found = key();
  if (!found) throw new Error("TOTP_ENCRYPTION_KEY has to be 32 random bytes, in base64.");
  return found;
}

/** Locks a secret for one person, so that it can't be moved to another person's row. */
export function encryptSecret(secret: string, person: string): string {
  const once = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyOrStop(), once, { authTagLength: 16 }).setAAD(Buffer.from(person));
  const locked = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return ["v1", ...[once, locked, cipher.getAuthTag()].map((part) => part.toString("base64url"))].join(".");
}

/** Throws when the secret was changed, or belongs to someone else. */
export function decryptSecret(kept: string, person: string): string {
  const [once, locked, seal] = kept
    .split(".")
    .slice(1)
    .map((part) => Buffer.from(part, "base64url"));
  const decipher = createDecipheriv("aes-256-gcm", keyOrStop(), once!, { authTagLength: 16 });
  decipher.setAAD(Buffer.from(person)).setAuthTag(seal!);
  return Buffer.concat([decipher.update(locked!), decipher.final()]).toString("utf8");
}

/** Ten codes of 10 characters, without the letters and digits that look alike. Keep only their fingerprints. */
export function newBackupCodes(): string[] {
  const letters = "23456789abcdefghjkmnpqrstuvwxyz";
  return Array.from({ length: 10 }, () =>
    Array.from({ length: 10 }, () => letters[randomInt(letters.length)]).join(""),
  );
}

/** A QR code as one SVG path, in a square of `size` by `size`. */
export function qrCode(text: string): { size: number; path: string } {
  const { data, size } = encode(text, { border: 2 });
  const path = data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : []))).join("");
  return { size, path };
}
