import { captureException } from "@sentry/nextjs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { captchaSiteKey, isPerson } from "@/lib/captcha";

vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));

const siteKey = "0x4AAAAAAA-made-up-site";
const secret = "0x4AAAAAAA-made-up-and-longer-secret";

/** What Cloudflare answers, as its published test keys showed on 24 December 2026. */
const cloudflare = (answer: () => Response | Promise<Response>) => {
  const called = vi.fn(async (_to: string, _sent: RequestInit) => answer());
  vi.stubGlobal("fetch", called);
  return called;
};
const refuses = (...codes: string[]) =>
  cloudflare(() => Response.json({ success: false, "error-codes": codes, messages: [] }));

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_CLOUDFLARE_TURNSTILE_SITE_KEY", siteKey);
  vi.stubEnv("CLOUDFLARE_TURNSTILE_SECRET_KEY", secret);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("lets a person in whom Cloudflare has checked, and says nothing about them", async () => {
  const called = cloudflare(() => Response.json({ success: true, "error-codes": [] }));
  expect(await isPerson("a-token")).toBe(true);
  const [to, sent] = called.mock.calls[0]!;
  expect(to).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
  expect(Object.fromEntries(sent.body as URLSearchParams)).toEqual({ secret, response: "a-token" });
});

it.each(["missing-input-response", "invalid-input-response", "timeout-or-duplicate", "bad-request"])(
  "refuses when Cloudflare says %s",
  async (code) => {
    refuses(code);
    expect(await isPerson("a-token")).toBe(false);
    expect(captureException).not.toHaveBeenCalled();
  },
);

it("asks Cloudflare even without a token, so that a lost Cloudflare can be told from a robot", async () => {
  const called = refuses("missing-input-response");
  expect(await isPerson("")).toBe(false);
  expect(called).toHaveBeenCalledOnce();
});

// Whatever Cloudflare would answer to these, a robot must not find one that lets everyone in.
it.each(["a".repeat(2049), "\u{1f600}", "a b", "a\0", "\ud800", "<x>"])(
  "sends only what can be a token",
  async (token) => {
    const called = refuses("missing-input-response");
    expect(await isPerson(token)).toBe(false);
    expect(new URLSearchParams(called.mock.calls[0]![1].body as URLSearchParams).get("response")).toBe("");
  },
);

// Nobody may be locked out because of Cloudflare or a key that was pasted wrong. The limit on wrong passwords stays.
it.each<[string, () => Response | Promise<Response>]>([
  ["can't be reached", () => Promise.reject(new TypeError("fetch failed"))],
  ["is broken", () => new Response("<html>", { status: 502 })],
  ["has a fault of its own", () => Response.json({ success: false, "error-codes": ["internal-error"] })],
  [
    "doesn't know the secret key",
    () => Response.json({ success: false, "error-codes": ["invalid-input-secret"] }, { status: 400 }),
  ],
  ["says nothing useful", () => Response.json({})],
])("lets everyone in and reports it when Cloudflare %s", async (_what, answer) => {
  cloudflare(answer);
  expect(await isPerson("a-token")).toBe(true);
  expect(captureException).toHaveBeenCalledOnce();
  expect(String(vi.mocked(captureException).mock.calls[0]![0])).not.toContain(secret);
});

it("waits 5 seconds for Cloudflare at most", async () => {
  vi.useFakeTimers();
  try {
    cloudflare(() => new Promise(() => {}));
    const done = vi.fn();
    void isPerson("a-token").then(done);
    await vi.advanceTimersByTimeAsync(5000);
    expect(done).toHaveBeenCalledWith(true);
  } finally {
    vi.useRealTimers();
  }
});

it.each([
  ["the site key is missing", "", secret],
  ["the secret key is missing", siteKey, ""],
  // The page would show the secret to everyone.
  ["the two keys are in each other's place", secret, siteKey],
  ["the same key is in both places", siteKey, siteKey],
])("is off, with nothing on the page, when %s", async (_what, site, hidden) => {
  vi.stubEnv("NEXT_PUBLIC_CLOUDFLARE_TURNSTILE_SITE_KEY", site);
  vi.stubEnv("CLOUDFLARE_TURNSTILE_SECRET_KEY", hidden);
  const called = refuses("missing-input-response");
  expect(captchaSiteKey()).toBeUndefined();
  expect(await isPerson("")).toBe(true);
  expect(called).not.toHaveBeenCalled();
});

it("reports two keys that can't be right, and is silent when one is taken away on purpose", async () => {
  vi.stubEnv("NEXT_PUBLIC_CLOUDFLARE_TURNSTILE_SITE_KEY", secret);
  vi.stubEnv("CLOUDFLARE_TURNSTILE_SECRET_KEY", siteKey);
  await isPerson("");
  expect(captureException).toHaveBeenCalledOnce();
  expect(String(vi.mocked(captureException).mock.calls[0]![0])).not.toMatch(/0x4/);
  vi.stubEnv("CLOUDFLARE_TURNSTILE_SECRET_KEY", "");
  await isPerson("");
  expect(captureException).toHaveBeenCalledOnce();
});

it("takes the keys as they were pasted, with spaces or quotes around", async () => {
  vi.stubEnv("NEXT_PUBLIC_CLOUDFLARE_TURNSTILE_SITE_KEY", ` "${siteKey}"\n`);
  vi.stubEnv("CLOUDFLARE_TURNSTILE_SECRET_KEY", `${secret} `);
  const called = cloudflare(() => Response.json({ success: true }));
  expect(captchaSiteKey()).toBe(siteKey);
  await isPerson("a-token");
  expect(new URLSearchParams(called.mock.calls[0]![1].body as URLSearchParams).get("secret")).toBe(secret);
});
