import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  appLink,
  appReady,
  decryptSecret,
  encryptSecret,
  newBackupCodes,
  newSecret,
  qrCode,
  stepOfCode,
} from "../../src/lib/two-factor.ts";

// The example of RFC 6238: the text 12345678901234567890, as an authenticator app writes it.
const example = "GEZDGNBVGY3TQOJQ".repeat(2);

describe("the 6-digit code of an authenticator app", () => {
  it.each([
    [59, "287082"],
    [1111111109, "081804"],
    [1111111111, "050471"],
    [1234567890, "005924"],
    [2000000000, "279037"],
    [20000000000, "353130"],
  ])("is right at second %i", (second, code) => {
    expect(stepOfCode(example, code, second * 1000)).toBe(Math.floor(second / 30));
  });

  it("may be one step early or late, and says which step it was", () => {
    const step = Math.floor(1234567890 / 30);
    const at = (steps: number) => stepOfCode(example, "005924", (step + steps) * 30_000);
    expect([-2, -1, 0, 1, 2].map(at)).toEqual([null, step, step, step, null]);
  });

  it("is wrong when it is anything but those 6 digits", () => {
    for (const code of ["", "5924", "0059240", "00592a", "005925"])
      expect(stepOfCode(example, code, 1234567890_000), code).toBeNull();
  });
});

it("a new secret is different each time, and as long as authenticator apps expect", () => {
  expect(newSecret()).toMatch(/^[A-Z2-7]{32}$/);
  expect(newSecret()).not.toBe(newSecret());
});

it("the link for the app names DayDesk and the person", () => {
  const link = new URL(appLink(example, "asha.k", "DayDesk Test"));
  expect(link.protocol + link.host + decodeURIComponent(link.pathname)).toBe("otpauth:totp/DayDesk Test:asha.k");
  expect(Object.fromEntries(link.searchParams)).toEqual({ secret: example, issuer: "DayDesk Test" });
});

describe("keeping a secret", () => {
  beforeEach(() => vi.stubEnv("TOTP_ENCRYPTION_KEY", randomBytes(32).toString("base64")));
  afterEach(() => vi.unstubAllEnvs());

  it("comes back for the same person only", () => {
    const kept = encryptSecret(example, "person 1");
    expect(kept).not.toContain(example);
    expect(kept).not.toBe(encryptSecret(example, "person 1"));
    expect(decryptSecret(kept, "person 1")).toBe(example);
    expect(() => decryptSecret(kept, "person 2")).toThrow();
  });

  it("is refused when someone changed it, or another key locked it", () => {
    const kept = encryptSecret(example, "person 1");
    const parts = kept.split(".");
    parts[2] = Buffer.from("something else").toString("base64url");
    expect(() => decryptSecret(parts.join("."), "person 1")).toThrow();
    expect(() => decryptSecret(kept.slice(0, -4), "person 1")).toThrow();
    vi.stubEnv("TOTP_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    expect(() => decryptSecret(kept, "person 1")).toThrow();
  });

  it("needs a key of the right length, and says when there is none", () => {
    expect(appReady()).toBe(true);
    for (const key of ["", "short", randomBytes(16).toString("base64")]) {
      vi.stubEnv("TOTP_ENCRYPTION_KEY", key);
      expect(appReady()).toBe(false);
      expect(() => encryptSecret(example, "person 1")).toThrow("TOTP_ENCRYPTION_KEY");
    }
  });
});

it("backup codes are 10 different codes of 10 characters that can't be mistaken for each other", () => {
  const codes = newBackupCodes();
  expect(new Set(codes).size).toBe(10);
  for (const code of codes) expect(code).toMatch(/^[2-9a-hjkmnp-z]{10}$/);
});

it("the QR code is a square of squares", () => {
  const { size, path } = qrCode("otpauth://totp/a?secret=b");
  expect(size).toBeGreaterThan(20);
  expect(path).toMatch(/^(M\d+ \d+h\d+v1h-\d+z)+$/);
});
