import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { signInFetch } from "@/lib/database/sign-in-fetch";
import { proxy } from "@/proxy";

const text = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
/** A made-up sign-in whose token ended a minute ago, so the proxy has to renew it. */
const oldSignIn = {
  access_token: `${text({ alg: "HS256" })}.${text({ sub: "x", exp: 1 })}.x`,
  refresh_token: "made-up",
  token_type: "bearer",
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) - 60,
  user: { id: "x" },
};
const cookie = `daydesk-sign-in=base64-${text(oldSignIn)}`;
const open = () =>
  proxy(new NextRequest("http://work.daydesk.in/me-profile", { headers: { cookie, "x-real-ip": "192.0.2.7" } }));

const answers = (work: () => Promise<Response>) => {
  const called = vi.fn<typeof fetch>(work);
  vi.stubGlobal("fetch", called);
  return called;
};
const refuse = (status: number, code: string) => async () => Response.json({ code, message: code }, { status });

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://database.example");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_made_up");
  vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_made_up");
  vi.stubEnv("VERCEL", "1");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each([
  [429, "over_request_rate_limit"],
  [500, "unexpected_failure"],
])("keeps the person signed in when the sign-in service answers %s", async (status, code) => {
  answers(refuse(status, code));
  const response = await open();
  expect(response.headers.get("location")).toBeNull();
  expect(response.headers.get("set-cookie")).toBeNull();
  expect(response.headers.get("x-middleware-request-cookie")).toContain("daydesk-sign-in=base64-");
});

it("signs out when the sign-in really is over", async () => {
  answers(refuse(400, "refresh_token_not_found"));
  const response = await open();
  expect(response.headers.get("location")).toContain("/sign-in?say=ended&next=%2Fme-profile");
  expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
});

it("lets the page go on after 3 seconds when the sign-in service doesn't answer", async () => {
  vi.useFakeTimers();
  answers(refuse(503, "unavailable"));
  const done = vi.fn();
  void open().then(done);
  await vi.advanceTimersByTimeAsync(3000);
  expect(done).toHaveBeenCalled();
  expect(done.mock.calls[0]![0].headers.get("set-cookie")).toBeNull();
});

it("tells the sign-in service each visitor's own address, so that customers don't use up each other's tries", async () => {
  const called = answers(refuse(429, "over_request_rate_limit"));
  await open();
  const sent = new Headers(called.mock.calls[0]![1]!.headers);
  expect(sent.get("sb-forwarded-for")).toBe("192.0.2.7");
  expect(sent.get("apikey")).toBe("sb_secret_made_up");
});

it("uses the server key for nothing but signing in and renewing", async () => {
  const called = answers(async () => Response.json({}));
  const ask = signInFetch("192.0.2.7");
  const headers = { apikey: "sb_publishable_made_up", authorization: "Bearer a-person" };
  for (const path of ["/rest/v1/rpc/me", "/auth/v1/user", "/auth/v1/logout", "/rest/v1/auth/v1/token"])
    await ask(`https://database.example${path}`, { headers });
  vi.stubEnv("SUPABASE_SECRET_KEY", "");
  await ask("https://database.example/auth/v1/token?grant_type=password", { headers });
  for (const [, init] of called.mock.calls) expect(init!.headers).toEqual(headers);
});

it.each([
  // [what is owed], [page asked for], [where it leads; null means that the page opens]
  [{ second_step: "code" }, "/set-security?find=b", "/two-factor?next=%2Fset-security%3Ffind%3Db"],
  [{ second_step: "set_up" }, "/me-profile", "/two-factor/set-up?next=%2Fme-profile"],
  [{ second_step: "set_up", must_change_password: true }, "/me-profile", "/change-password?next=%2Fme-profile"],
  [{ second_step: "code" }, "/two-factor/set-up?next=%2Fset-handover", "/two-factor?next=%2Fset-handover"],
  [{ second_step: "code" }, "/two-factor", null],
  [{ second_step: "code" }, "/sign-in", "/two-factor"],
  // Nothing is owed: these pages ask someone who is in for a fresh code, or let them change how it is done.
  [{}, "/two-factor", null],
  [{}, "/two-factor/set-up", null],
  [{}, "/set-security", null],
])("with %o, %s leads to %s", async (owed, asked, leads) => {
  const now = {
    ...oldSignIn,
    access_token: `${text({ alg: "HS256" })}.${text({ sub: "x", exp: 9_999_999_999 })}.x`,
    expires_at: 9_999_999_999,
  };
  answers(async () => Response.json({ must_change_password: false, second_step: null, ...owed }));
  const response = await proxy(
    new NextRequest(`http://work.daydesk.in${asked}`, { headers: { cookie: `daydesk-sign-in=base64-${text(now)}` } }),
  );
  expect(response.headers.get("location")?.replace("http://work.daydesk.in", "") ?? null).toBe(leads);
});

it.each([
  // [may open Monitor], [has Work], [address], [module used last], [where the address leads]
  [true, true, "work.daydesk.in", "", "https://work.daydesk.in/work-home"],
  [true, true, "monitor.daydesk.in", "work", "https://monitor.daydesk.in/mon-home"],
  [true, true, "www.daydesk.in", "", "https://monitor.daydesk.in/mon-home"],
  [true, true, "www.daydesk.in", "work", "https://work.daydesk.in/work-home"],
  [true, false, "work.daydesk.in", "", "https://monitor.daydesk.in/mon-home"],
  [false, true, "monitor.daydesk.in", "", "https://work.daydesk.in/work-my"],
  [false, true, "www.daydesk.in", "monitor", "https://work.daydesk.in/work-my"],
])(
  "someone signed in (Monitor %s, Work %s) at %s, last in '%s', starts on %s",
  async (monitors, works, host, last, leads) => {
    const now = {
      ...oldSignIn,
      access_token: `${text({ alg: "HS256" })}.${text({ sub: "x", exp: 9_999_999_999 })}.x`,
      expires_at: 9_999_999_999,
    };
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async (asked) => {
        const name = String(asked instanceof Request ? asked.url : asked)
          .split("/")
          .at(-1);
        if (name === "starts_at") return Response.json(monitors ? "monitor" : "work");
        if (name === "work_menu") return Response.json(works ? {} : null);
        return Response.json({ must_change_password: false, second_step: null });
      }),
    );
    const response = await proxy(
      new NextRequest(`https://${host}/home`, {
        headers: { host, cookie: `daydesk-sign-in=base64-${text(now)}${last && `; last-module=${last}`}` },
      }),
    );
    expect(response.headers.get("location")).toBe(leads);
  },
);
