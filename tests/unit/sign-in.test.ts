import { afterEach, describe, expect, it, vi } from "vitest";
import { readdirSync } from "node:fs";
import { deviceFrom } from "@/modules/sign-in/device";
import { appPages, isAppPage, recordPages, safeNext, siteAddress, siteOf, startsAt } from "@/modules/sign-in/addresses";
import { AuthApiError, AuthWeakPasswordError } from "@supabase/supabase-js";
import { passwordProblem, refusedPassword, tooManyTries, usernameProblem, wrongDetails } from "@/modules/sign-in/words";
import { emailIsSetUp, sendEmail } from "@/lib/email";

describe("the words after a wrong sign-in", () => {
  it("count down", () => {
    expect(wrongDetails(2)).toBe("Sign-in details incorrect. 2 tries left before a 15-minute wait.");
    expect(wrongDetails(1)).toBe("Sign-in details incorrect. 1 try left before a 15-minute wait.");
  });
  it("say how long is left to wait", () => {
    expect(tooManyTries(900)).toBe("Too many tries. Try again in 15 minutes.");
    expect(tooManyTries(61)).toBe("Too many tries. Try again in 2 minutes.");
    expect(tooManyTries(12)).toBe("Too many tries. Try again in 1 minute.");
    expect(tooManyTries(86_000)).toBe("Too many tries. Try again in 24 hours.");
  });
});

describe("a new password", () => {
  it.each([
    ["Abcdefg1", undefined],
    ["aA1".repeat(24), undefined],
    ["Abcdef1", "Use at least 8 characters."],
    ["aA1".repeat(24) + "x", "Use at most 72 characters."],
    // The sign-in service counts bytes, and a Malayalam letter takes three.
    ["aA1" + "\u0d15".repeat(24), "This password is too long. Letters outside A to Z take more room."],
    ["abcdefg1", "Use a capital letter, a small letter and a digit."],
    ["ABCDEFG1", "Use a capital letter, a small letter and a digit."],
    ["Abcdefgh", "Use a capital letter, a small letter and a digit."],
    ["12345678", "Use a capital letter, a small letter and a digit."],
    ["", "Enter a password."],
  ])("%s", (password, problem) => expect(passwordProblem(password)).toBe(problem));
});

describe("a password that the sign-in service refuses", () => {
  const refused = (...reasons: string[]) =>
    refusedPassword(new AuthWeakPasswordError("weak", 422, reasons as AuthWeakPasswordError["reasons"]));
  const leaked = "This password has appeared in a known leak. Choose another one.";
  const tooSimple =
    "This password is too easy to guess. Choose a longer one, with capital letters, small letters and digits.";
  it("because it stands on a list of leaked ones gets words of its own", () => {
    expect(refused("pwned")).toBe(leaked);
    expect(refused("length", "pwned")).toBe(leaked);
  });
  it("because it is too simple is told what it needs", () => {
    expect(refused("length")).toBe(tooSimple);
    expect(refused("characters")).toBe(tooSimple);
    expect(refused()).toBe(tooSimple);
  });
  it("differs from everything else that can go wrong", () => {
    for (const error of [new AuthApiError("same", 422, "same_password"), new Error("weak_password"), undefined, null])
      expect(refusedPassword(error)).toBeUndefined();
  });
});

describe("a username", () => {
  it.each([
    ["arjun.m", undefined],
    [" Arjun.M ", undefined],
    ["", "Enter a username."],
    ["ab", "Use 3 to 30 characters."],
    ["a".repeat(31), "Use 3 to 30 characters."],
    ["arjun,m", "Use letters, digits, dot, hyphen and underscore only."],
    ["arjun.", "Start and end with a letter or a digit."],
  ])("%s", (username, problem) => expect(usernameProblem(username)).toBe(problem));
});

describe("where a person goes after signing in", () => {
  it("is a page of DayDesk and nowhere else", () => {
    expect(safeNext("/me-profile?tab=1")).toBe("/me-profile?tab=1");
    for (const address of [
      "https://example.com",
      "//example.com",
      "/\\example.com",
      "/\t/example.com",
      "javascript:alert(1)",
      "me-profile",
      "",
      null,
      "/sign-in",
    ])
      expect(safeNext(address), String(address)).toBe("/");
  });

  it("is never another website, however the address is dressed up", () => {
    for (const address of [
      "/me-profile/..//example.com",
      "/device-/..//example.com",
      "/device/..//example.com",
      "/device-\\..\\\\example.com",
      "/device-/%2e%2e//example.com",
      "/device-/.\t.//example.com",
    ])
      expect(safeNext(address), address).toBe("/");
    expect(safeNext("/device-DEV-001/../mon-all-devices?a=1#b")).toBe("/mon-all-devices?a=1#b");
    // Addresses from before PCs became devices.
    expect(safeNext("/pc-PC-001?tab=1")).toBe("/device-PC-001?tab=1");
    expect(safeNext("/mon-pcs")).toBe("/mon-all-devices");
    expect(safeNext("/pc-PC-001/../../example.com")).toBe("/");
  });

  it("is the address of the module, on the live addresses only", () => {
    expect(siteAddress("monitor", "work.daydesk.in")).toBe("https://monitor.daydesk.in");
    expect(siteAddress("work", "www.daydesk.in")).toBe("https://work.daydesk.in");
    expect(siteAddress("work", "daydesk-git-branch.vercel.app")).toBe("");
    expect(siteAddress("work", "daydesk.in.example.com")).toBe("");
    expect(siteAddress("work", "127.0.0.1:3100")).toBe("");
  });

  it.each([
    ["/work-tasks?view=board", "work"],
    ["/task-P001-TSK-004", "work"],
    ["/Project-P001", "work"],
    ["/mon-now", "monitor"],
    ["/device-DEV-001", "monitor"],
    ["/person-40128301", "monitor"],
    ["/me-profile", undefined],
    ["/set-users", undefined],
    ["/", undefined],
  ])("%s belongs to %s", (page, site) => expect(siteOf(page)).toBe(site));

  describe("without a page of their own choice, is", () => {
    const [monitor, work, www] = ["monitor.daydesk.in", "work.daydesk.in", "www.daydesk.in"];
    const summary = "https://monitor.daydesk.in/mon-home";
    const myWork = "https://work.daydesk.in/work-my";
    const dashboard = "https://work.daydesk.in/work-home";
    const both = { starts_at: "monitor", work_menu: {} };
    const onlyMonitor = { starts_at: "monitor", work_menu: null };
    const onlyWork = { starts_at: "work", work_menu: {} };
    const leadsWorkAlone = { starts_at: "dashboard", work_menu: {} };
    const neither = { starts_at: "profile", work_menu: null };
    it.each([
      // [what the database says], [address], [module used last], [where they land]
      ["both", both, monitor, "work", summary],
      ["both", both, work, "monitor", dashboard],
      ["both", both, www, undefined, summary],
      ["both", both, www, "work", dashboard],
      ["both", both, www, "monitor", summary],
      ["both", both, www, "nonsense", summary],
      ["Monitor alone", onlyMonitor, monitor, undefined, summary],
      ["Monitor alone", onlyMonitor, work, "work", summary],
      ["Monitor alone", onlyMonitor, www, "work", summary],
      ["Work alone", onlyWork, monitor, "monitor", myWork],
      ["Work alone", onlyWork, work, undefined, myWork],
      ["Work alone", onlyWork, www, undefined, myWork],
      ["Work alone, looking after others", leadsWorkAlone, monitor, "monitor", dashboard],
      ["Work alone, looking after others", leadsWorkAlone, "127.0.0.1", undefined, "/work-home"],
      ["neither", neither, work, undefined, "/me-profile"],
      ["both", both, "127.0.0.1", "work", "/work-home"],
      ["Work alone", onlyWork, "work.localhost", undefined, "/work-my"],
    ] as const)("with %s", async (_modules, says, host, last, page) =>
      expect(await startsAt(async (name) => says[name], host, last)).toBe(page),
    );
  });

  it("every page behind the sign-in is on the list that asks for one", () => {
    const pages = readdirSync(new URL("../../src/app/(app)", import.meta.url), { recursive: true, withFileTypes: true })
      .filter((file) => /^(page|route)\.tsx?$/.test(file.name))
      .map((file) => file.parentPath.split("(app)")[1]!);
    expect(pages.length).toBeGreaterThan(0);
    for (const page of pages) expect(isAppPage(page), page).toBe(true);
    for (const page of appPages) expect(pages).toContain(page);
    for (const [address, folder] of Object.entries(recordPages)) {
      expect(
        pages.some((page) => page.startsWith(`${folder}[`)),
        folder,
      ).toBe(true);
      expect(isAppPage(`${address}1`)).toBe(true);
      // The rewrite in next.config.ts takes capitals too.
      expect(isAppPage(`${address.toUpperCase()}1`)).toBe(true);
    }
    expect(isAppPage("/sign-in")).toBe(false);
  });
});

describe("the device of a session", () => {
  it.each([
    [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
      "Windows",
      "Chrome",
    ],
    [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0",
      "Windows",
      "Edge",
    ],
    [
      "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1",
      "iPhone",
      "Safari",
    ],
    ["Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36", "Android", "Chrome"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:145.0) Gecko/20100101 Firefox/145.0", "Mac", "Firefox"],
    ["", "Unknown device", "Unknown browser"],
  ])("%s", (agent, device, browser) => expect(deviceFrom(agent)).toEqual({ device, browser }));
});

describe("sending an email", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  const letter = {
    to: { email: "new@mail.test", name: "New" },
    subject: "Hello <you>",
    text: "Line one\n\n<b>two</b>",
  };
  const ready = () => {
    vi.stubEnv("EMAIL_API_URL", "https://mail.test/v1.1/email");
    vi.stubEnv("EMAIL_FROM", "DayDesk <hello@daydesk.test>");
    vi.stubEnv("ZOHO_CPAAS_EMAIL_KEY", "stand-in");
  };

  it("hands it to the email service, with opens and clicks not followed", async () => {
    ready();
    const send = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", send);
    await sendEmail(letter);
    const [address, request] = send.mock.calls[0] as unknown as [string, RequestInit];
    expect(address).toBe("https://mail.test/v1.1/email");
    expect(new Headers(request.headers).get("authorization")).toBe("Zoho-enczapikey stand-in");
    expect(JSON.parse(String(request.body))).toEqual({
      from: { address: "hello@daydesk.test", name: "DayDesk" },
      to: [{ email_address: { address: "new@mail.test", name: "New" } }],
      subject: "Hello <you>",
      textbody: "Line one\n\n<b>two</b>",
      htmlbody: "<p>Line one</p><p>&lt;b&gt;two&lt;/b&gt;</p>",
      track_opens: false,
      track_clicks: false,
    });
  });

  it("names who gets the answer, when that isn't the sender", async () => {
    ready();
    const send = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", send);
    await sendEmail({ ...letter, replyTo: { email: "meera@mail.test", name: "Meera" } });
    const [, request] = send.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(request.body)).reply_to).toEqual([{ address: "meera@mail.test", name: "Meera" }]);
  });

  const sentWith = async (settings: Record<string, string>) => {
    ready();
    for (const [name, value] of Object.entries(settings)) vi.stubEnv(name, value);
    const send = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", send);
    await sendEmail(letter);
    const [address, request] = send.mock.calls[0] as unknown as [string, RequestInit];
    return {
      address,
      authorization: new Headers(request.headers).get("authorization"),
      from: JSON.parse(String(request.body)).from,
    };
  };

  it.each([
    "stand-in",
    "Zoho-enczapikey stand-in",
    "zoho-enczapikey  stand-in",
    "Authorization: Zoho-enczapikey stand-in",
    " stand-in\n",
    '"stand-in"',
    "'Zoho-enczapikey stand-in'",
    "“stand-in”",
    'Zoho-enczapikey "stand-in"',
  ])("takes the token as it was copied: %j", async (key) => {
    const { authorization } = await sentWith({ ZOHO_CPAAS_EMAIL_KEY: key });
    expect(authorization).toBe("Zoho-enczapikey stand-in");
  });

  it.each([
    "https://mail.test/v1.1/email",
    " https://mail.test/v1.1/email/\n",
    "'https://mail.test/'",
    "mail.test/",
    "mail.test",
  ])("takes the service's address as it was copied: %j", async (copied) => {
    const { address } = await sentWith({ EMAIL_API_URL: copied });
    expect(address).toBe("https://mail.test/v1.1/email");
  });

  it.each([
    ["EMAIL_API_URL", "http://mail.test/v1.1/email"],
    ["EMAIL_API_URL", "https:// mail.test"],
    ["EMAIL_API_URL", "https//mail.test/v1.1/email"],
    ["EMAIL_API_URL", "Zoho-enczapikey a-token"],
    ["EMAIL_API_URL", "a-token"],
    ["EMAIL_API_URL", "no-reply@daydesk.test"],
    ["EMAIL_FROM", "DayDesk"],
    ["EMAIL_FROM", "mailto:no-reply@daydesk.test"],
    ["EMAIL_FROM", "DayDesk <no-reply@daydesk>"],
    ["ZOHO_CPAAS_EMAIL_KEY", "Zoho-enczapikey"],
    ["ZOHO_CPAAS_EMAIL_KEY", "a-to\nken"],
    ["ZOHO_CPAAS_EMAIL_KEY", "a-to\u200bken"],
    ["ZOHO_CPAAS_EMAIL_KEY", "https://mail.test/v1.1/email"],
    ["ZOHO_CPAAS_EMAIL_KEY", "DayDesk <no-reply@daydesk.test>"],
  ])("counts a wrong %s as missing, and doesn't tell what was typed: %j", async (name, typed) => {
    ready();
    vi.stubEnv(name, typed);
    const send = vi.fn();
    vi.stubGlobal("fetch", send);
    expect(emailIsSetUp()).toBe(false);
    const problem = await sendEmail(letter).catch((error: Error) => error);
    expect(problem).toEqual(new Error("Email isn't set up yet"));
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    ["DayDesk - Notifications <no-reply@daydesk.test>", "DayDesk - Notifications"],
    [" DayDesk <no-reply@daydesk.test> ", "DayDesk"],
    ['"DayDesk" < no-reply@daydesk.test >', "DayDesk"],
    ['"DayDesk <no-reply@daydesk.test>"', "DayDesk"],
    ["no-reply@daydesk.test", "DayDesk"],
  ])("takes the sender as it was copied: %j", async (copied, name) => {
    const { from } = await sentWith({ EMAIL_FROM: copied });
    expect(from).toEqual({ address: "no-reply@daydesk.test", name });
  });

  it.each([
    [{ error: { code: "TM_4001", details: [{ code: "SM_111", target: "new@mail.test" }] } }, " (TM_4001, SM_111)"],
    [{ data: [{ error_code: "TM_3004", message: "AB_1234@mail.test" }], message: "error" }, " (TM_3004)"],
    [{ error: { code: "new@mail.test" } }, ""],
  ])("says the service's own codes for what went wrong, and nothing else of its answer", async (refused, codes) => {
    ready();
    vi.stubGlobal("fetch", async () => Response.json(refused, { status: 401 }));
    const problem = await sendEmail(letter).catch((error: Error) => error);
    expect((problem as Error).message).toBe(`The email service answered 401${codes}`);
  });

  it("tries once more, then says that it failed without naming the person", async () => {
    ready();
    const send = vi.fn(async () => new Response("new@mail.test was refused", { status: 500 }));
    vi.stubGlobal("fetch", send);
    await expect(sendEmail(letter)).rejects.toThrow(/^The email service answered 500$/);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("says so while the email account isn't set up", async () => {
    await expect(sendEmail(letter)).rejects.toThrow("Email isn't set up yet");
  });

  it("never writes to a made-up .example address", async () => {
    ready();
    const send = vi.fn();
    vi.stubGlobal("fetch", send);
    await sendEmail({ ...letter, to: { email: "arjun.menon@demoexports.example", name: "Arjun" } });
    expect(send).not.toHaveBeenCalled();
  });
});
