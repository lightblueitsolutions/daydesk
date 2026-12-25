import { createECDH, randomBytes } from "node:crypto";
import { captureException } from "@sentry/nextjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendDirect, sendNow, sendWaitingMessages } from "@/modules/messages/send";
import { mayBePushedTo, sendPush } from "@/modules/messages/push";

const run = vi.hoisted(() => vi.fn());
vi.mock("@/lib/database/clients", () => ({ asServer: () => "server", run }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));

const calls = (name: string) => run.mock.calls.filter(([, called]) => called === name).map(([, , values]) => values);
const site = "http://site.test";
// Made for this test. The pair opens nothing.
const pair = (() => {
  const keys = createECDH("prime256v1");
  keys.generateKeys();
  return { open: keys.getPublicKey("base64url"), own: keys.getPrivateKey("base64url").padStart(43, "A") };
})();

beforeEach(() => {
  vi.stubEnv("EMAIL_API_URL", "https://mail.test/v1.1/email");
  vi.stubEnv("EMAIL_FROM", "DayDesk <hello@daydesk.test>");
  vi.stubEnv("ZOHO_CPAAS_EMAIL_KEY", "stand-in");
  vi.stubEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY", pair.open);
  vi.stubEnv("VAPID_PRIVATE_KEY", pair.own);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

const browser = (id: string, endpoint: string) => {
  const keys = createECDH("prime256v1");
  keys.generateKeys();
  return {
    id,
    endpoint,
    public_key: keys.getPublicKey("base64url"),
    secret: randomBytes(16).toString("base64url"),
  };
};
const one = {
  id: "1",
  channel: "email",
  event: "seats_approved",
  message: "seat.request_decided",
  email: "omana@mail.test",
  name: "Omana",
  company: "Test Traders",
  zone: "Asia/Kolkata",
  words: [],
  facts: { number: "SR-02", device_seats: 1, work_seats: 0 },
  link: "/set-subscription",
  at: "2026-12-22T09:32:00Z",
  wording: null,
  browsers: null,
};
/** The database hands these out, then nothing more. */
const hands = (...lots: object[][]) => {
  const left = [...lots];
  run.mockImplementation(async (_server, name) => (name === "messages_take" ? (left.shift() ?? []) : null));
};
const answers = (status: (address: string, body: string) => number) => {
  const send = vi.fn(
    async (address: string | URL, { body }: RequestInit) =>
      new Response(null, { status: status(String(address), String(body)) }),
  );
  vi.stubGlobal("fetch", send);
  return send;
};

describe("the messages that wait", () => {
  it("stay where they are while nothing is set up", async () => {
    vi.stubEnv("ZOHO_CPAAS_EMAIL_KEY", "");
    vi.stubEnv("VAPID_PRIVATE_KEY", "");
    await sendWaitingMessages(site);
    expect(run).not.toHaveBeenCalled();
  });

  it("are asked for on the channels that are set up", async () => {
    vi.stubEnv("ZOHO_CPAAS_EMAIL_KEY", "");
    hands([]);
    await sendWaitingMessages(site);
    expect(calls("messages_take")).toEqual([{ channels: ["push"] }]);
  });

  it("still reach the browsers when the email service's address was pasted wrongly", async () => {
    vi.stubEnv("EMAIL_API_URL", "Zoho-enczapikey a-token");
    hands([]);
    await sendWaitingMessages(site);
    expect(calls("messages_take")).toEqual([{ channels: ["push"] }]);
  });

  it("are marked one by one, so one that fails doesn't hold up or repeat the others", async () => {
    hands(
      [
        { ...one, id: "1", email: "bad@mail.test" },
        { ...one, id: "2" },
      ],
      [{ ...one, id: "3" }],
    );
    const send = answers((_address, body) => (body.includes("bad@") ? 500 : 200));
    await sendWaitingMessages(site);
    expect(calls("message_done")).toEqual(
      expect.arrayContaining([{ message: "1", problem: "answered_500" }, { message: "2" }, { message: "3" }]),
    );
    // The queue tries it again in 10 minutes, so it isn't tried twice now.
    expect(send).toHaveBeenCalledTimes(3);
    const [[error, about]] = vi.mocked(captureException).mock.calls as [[Error, unknown]];
    expect(`${error.message} ${JSON.stringify(about)}`).not.toMatch(/bad@|Omana/);
  });

  it("are all written down, also when the database misses one answer", async () => {
    const lots = [
      [
        { ...one, id: "1" },
        { ...one, id: "2" },
        { ...one, id: "3" },
      ],
      [],
    ];
    const missed: string[] = [];
    run.mockImplementation(async (_server, name, values) => {
      if (name === "messages_take") return lots.shift() ?? [];
      const { message } = values as { message: string };
      if (message === "1" || (message === "2" && !missed.includes("2"))) {
        missed.push(message);
        throw new Error("no answer");
      }
      return null;
    });
    answers(() => 200);
    await expect(sendWaitingMessages(site)).rejects.toThrow("no answer");
    const done = calls("message_done").map((values) => (values as { message: string }).message);
    expect(done.filter((id) => id === "1")).toHaveLength(2);
    expect(done.filter((id) => id === "2")).toHaveLength(2);
    expect(done.filter((id) => id === "3")).toHaveLength(1);
  });

  it("to a made-up address are written down as not sent", async () => {
    hands([{ ...one, email: "arjun.menon@demoexports.example" }]);
    const send = answers(() => 200);
    await sendWaitingMessages(site);
    expect(send).not.toHaveBeenCalled();
    expect(calls("message_done")).toEqual([{ message: "1", problem: "made_up" }]);
    expect(captureException).not.toHaveBeenCalled();
  });

  it("that this version of the site has no words for are tried once more, by a newer one", async () => {
    hands([{ ...one, event: "something_new" }]);
    answers(() => 200);
    await sendWaitingMessages(site);
    expect(calls("message_done")).toEqual([{ message: "1", problem: "unknown" }]);
  });

  it("go to every browser of the person, and forget one that is gone", async () => {
    const browsers = [
      browser("a", "https://fcm.googleapis.com/fcm/send/one"),
      browser("b", "https://updates.push.services.mozilla.com/wpush/v2/two"),
      browser("c", "https://fcm.googleapis.com/fcm/send/gone"),
    ];
    hands([{ ...one, channel: "push", browsers }]);
    const send = answers((address) => (address.endsWith("gone") ? 410 : 201));
    await sendWaitingMessages(site);
    expect(send.mock.calls.map(([address]) => address).sort()).toEqual(browsers.map(({ endpoint }) => endpoint).sort());
    expect(calls("message_done")).toEqual([{ message: "1", gone: ["c"] }]);
  });

  it("fail in the browser only when no browser took them", async () => {
    hands([{ ...one, channel: "push", browsers: [browser("a", "https://web.push.apple.com/x")] }]);
    answers(() => 503);
    await sendWaitingMessages(site);
    expect(calls("message_done")).toEqual([{ message: "1", problem: "answered_503", gone: [] }]);
  });
});

describe("a push message", () => {
  it.each([
    ["https://fcm.googleapis.com/fcm/send/x", true],
    ["https://jmt17.google.com/fcm/send/x", false],
    ["https://updates.push.services.mozilla.com/wpush/v2/x", true],
    ["https://web.push.apple.com/x", true],
    ["https://wns2-pn1p.notify.windows.com/w/?token=x", true],
    ["http://fcm.googleapis.com/fcm/send/x", false],
    ["https://fcm.googleapis.com:8443/x", false],
    ["https://fcm.googleapis.com.evil.test/x", false],
    ["https://user@fcm.googleapis.com/x", false],
    ["https://169.254.169.254/latest", false],
    ["https://notify.windows.com.evil.test/x", false],
    ["not an address", false],
  ])("may go to %s: %s", (address, may) => expect(mayBePushedTo(address)).toBe(may));

  it("is locked, so the browser's service can't read it", async () => {
    const send = answers(() => 201);
    const told = { title: "A secret title", body: "x", link: "http://site.test/", tag: "1" };
    expect(await sendPush(browser("a", "https://fcm.googleapis.com/x"), told)).toBe("sent");
    const [, request] = send.mock.calls[0]!;
    expect(String(Buffer.from(request.body as Uint8Array))).not.toContain("secret");
    const headers = new Headers(request.headers);
    expect(headers.get("content-encoding")).toBe("aes128gcm");
    expect(headers.get("ttl")).toBe("86400");
    expect(headers.get("authorization")).toMatch(/^vapid t=.+, k=/);
    expect(request.redirect).toBe("error");
  });

  it("isn't sent to an address that isn't a browser's service", async () => {
    const send = answers(() => 201);
    const told = { title: "x", body: "x", link: "x", tag: "1" };
    expect(await sendPush(browser("a", "https://evil.test/x"), told)).toBe("gone");
    expect(send).not.toHaveBeenCalled();
  });
});

describe("an email that someone waits for", () => {
  const code = {
    event: "signin.code",
    to: { email: "omana@mail.test", name: "Omana" },
    values: { code: "123456", code_expiry: "10 minutes" },
  } as const;
  const company = { is_on: true, company: "Test Traders", zone: "Asia/Kolkata", words: [], wording: null };
  const bodies = (send: ReturnType<typeof answers>) => send.mock.calls.map(([, { body }]) => JSON.parse(String(body)));

  it("leaves at once and is written down", async () => {
    run.mockImplementation(async (_server, name) => (name === "message_direct" ? company : null));
    const send = answers(() => 200);
    await sendDirect(code);
    expect(bodies(send)[0].subject).toBe("DayDesk: your sign-in code is 123456");
    expect(calls("message_note")).toEqual([{ event: "signin.code", address: "omana@mail.test" }]);
  });

  it("holds the company's own words", async () => {
    const wording = { title: "{{company_name}}: {{code}}", body: "Hi {{user_name}}: {{code}}" };
    run.mockImplementation(async (_server, name) => (name === "message_direct" ? { ...company, wording } : null));
    const send = answers(() => 200);
    await sendDirect(code);
    expect(bodies(send)[0]).toMatchObject({ subject: "Test Traders: 123456", textbody: "Hi Omana: 123456" });
  });

  it("doesn't leave when the company switched it off", async () => {
    run.mockImplementation(async (_server, name) => (name === "message_direct" ? { ...company, is_on: false } : null));
    const send = answers(() => 200);
    await sendDirect({ ...code, event: "signin.failed_web", values: { employee_name: "Nila" } });
    expect(send).not.toHaveBeenCalled();
    expect(calls("message_note")).toEqual([]);
  });

  it("still leaves when the company's words can't be read", async () => {
    run.mockImplementation(async (_server, name) => {
      if (name === "message_direct") throw new Error("no answer");
      return null;
    });
    const send = answers(() => 200);
    await sendDirect(code);
    expect(bodies(send)[0].subject).toBe("DayDesk: your sign-in code is 123456");
  });

  it("says so when it failed twice", async () => {
    run.mockImplementation(async (_server, name) => (name === "message_direct" ? company : null));
    const send = answers(() => 500);
    await expect(sendDirect(code)).rejects.toThrow("The email service answered 500");
    expect(send).toHaveBeenCalledTimes(2);
    expect(calls("message_note")).toEqual([
      { event: "signin.code", address: "omana@mail.test", problem: "answered_500" },
    ]);
  });
});

describe("an email in DayDesk's own words, such as an invitation", () => {
  const letter = { to: { email: "omana@mail.test", name: "Omana" }, subject: "Hello", text: "Hello" };

  it("counts towards the day's limit once it left", async () => {
    run.mockResolvedValue(null);
    answers(() => 200);
    await sendNow(letter);
    expect(calls("email_sent")).toHaveLength(1);
  });

  it("doesn't count when it failed, or when the address is made up", async () => {
    answers(() => 500);
    await expect(sendNow(letter)).rejects.toThrow("The email service answered 500");
    await sendNow({ ...letter, to: { email: "arjun.menon@demoexports.example", name: "Arjun" } });
    expect(calls("email_sent")).toEqual([]);
  });

  it("has left, also when the count can't be written down", async () => {
    run.mockRejectedValue(new Error("no answer"));
    answers(() => 200);
    await sendNow(letter);
    expect(captureException).toHaveBeenCalledOnce();
  });
});
