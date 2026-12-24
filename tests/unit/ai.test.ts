import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { toolNames, whatOf } from "@/modules/ai/activity";
import { connectorAddress, siteOrigin } from "@/modules/ai/address";
import { whereTo } from "@/modules/ai/allow";
import { aboutSignIn, challengeOf, isForUs, isReturnAddress } from "@/modules/ai/oauth";
import { toolsFor, whyNot } from "@/modules/ai/tools";
import { entryRow } from "@/modules/audit/entry";
import { isAppPage, safeNext, signInPage } from "@/modules/sign-in/addresses";
import { ownWords, productWords } from "@/modules/words/words";

vi.mock("@/modules/ai/actions", () => ({}));
afterEach(() => void vi.unstubAllEnvs());

describe("where an app may have the answer sent", () => {
  it.each([
    "https://ai.example/back",
    "https://ai.example:8443/back?from=daydesk",
    "http://localhost:33418/callback",
    "http://127.0.0.1/callback",
    "http://[::1]:5000/",
    "cursor://anysphere.cursor-mcp/oauth/callback",
  ])("%s", (address) => expect(isReturnAddress(address)).toBe(true));

  it.each([
    "http://ai.example/back",
    "http://127.0.0.1.evil.example/",
    "http://localhost.evil.example/",
    "https://me:secret@ai.example/",
    "https://ai.example/#part",
    "https://ai.example/#",
    "https://ai.example\\@evil.example/",
    "https://ai.example/ back",
    'https://ai.example/"><script>',
    "javascript:alert(1)",
    "data:text/html,hello",
    "file:///etc/passwd",
    "vbscript:x",
    "/back",
    "",
    null,
    7,
    ["https://ai.example/back"],
    `https://ai.example/${"x".repeat(500)}`,
  ])("never %s", (address) => expect(isReturnAddress(address)).toBe(false));

  it("is told to the person as what it is, not as what the app calls itself", () => {
    expect(whereTo("https://ai.example/back?name=Claude")).toBe("ai.example");
    expect(whereTo("http://127.0.0.1:33418/")).toBe("An app on this computer");
    expect(whereTo("http://[::1]:33418/")).toBe("An app on this computer");
    expect(whereTo("cursor://anysphere/x")).toBe("An app on this computer (cursor)");
  });
});

describe("the address of the connector", () => {
  const sent = (host: string) => new Headers({ host, "x-forwarded-host": host });
  it("is the live site's, whatever address a visitor used", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    for (const host of ["daydesk.in", "work.daydesk.in", "evil.example"])
      expect(connectorAddress(sent(host))).toBe("https://www.daydesk.in/connect-ai");
    expect(aboutSignIn(sent("evil.example")).authorization_endpoint).toBe("https://www.daydesk.in/connect-ai/allow");
  });
  it("is the only one that a key can be for", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    const here = sent("www.daydesk.in");
    for (const fits of [
      null,
      "",
      "https://www.daydesk.in/connect-ai",
      "https://www.daydesk.in/connect-ai/",
      siteOrigin(here),
    ])
      expect(isForUs(fits, here), String(fits)).toBe(true);
    for (const other of [
      "https://daydesk.in.evil.example/connect-ai",
      "https://www.daydesk.in/api",
      "http://www.daydesk.in/connect-ai",
    ])
      expect(isForUs(other, here), other).toBe(false);
  });
  it("keeps what the app asked through the sign-in", () => {
    const asked = "/connect-ai/allow?client_id=1&redirect_uri=https%3A%2F%2Fai.example%2Fback&state=a%26b";
    expect(isAppPage("/connect-ai/allow")).toBe(true);
    expect(isAppPage("/connect-ai")).toBe(false);
    expect(safeNext(asked)).toBe(asked);
    expect(new URLSearchParams(signInPage({ next: asked }).split("?")[1]).get("next")).toBe(asked);
  });
});

it("a proof is compared as RFC 7636 says", () => {
  // The example of the standard itself.
  expect(challengeOf("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe(
    "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
  );
});

describe("the tools", () => {
  it("are named and explained in the company's words, under names that stay", () => {
    const words = ownWords([{ word: "task", singular: "Job", plural: "Jobs" }]);
    const own = toolsFor(words);
    expect(own.map(({ name }) => name)).toEqual(toolsFor(productWords).map(({ name }) => name));
    expect(own.map(({ name }) => name).sort()).toEqual(Object.keys(toolNames(words)).sort());
    expect(own.find(({ name }) => name === "add_task")).toMatchObject({ title: "Add a job" });
    for (const { title, about } of own) expect(`${title} ${about}`).not.toMatch(/\btasks?\b/i);
    expect(whatOf({ tool: "list_tasks" }, words)).toBe("Jobs");
    expect(whatOf({ tool: "connected" }, words)).toBe("Connected");
  });

  it("are only those of the modules that the company has bought", () => {
    const offered = (monitoring: boolean, work: boolean) =>
      Object.fromEntries(toolsFor(productWords, { monitoring, work }).map((tool) => [tool.name, tool]));
    const [seen, done] = [offered(true, false), offered(false, true)];
    expect(Object.keys(seen)).toEqual([
      "about_me",
      "working_now",
      "people_on_day",
      "person_on_day",
      "list_alerts",
      "run_report",
    ]);
    expect(Object.keys(done).sort()).toEqual(
      Object.keys(offered(true, true))
        .filter((name) => !["working_now", "people_on_day", "person_on_day", "list_alerts"].includes(name))
        .sort(),
    );
    const takes = (tools: typeof seen, asked: object) =>
      z.strictObject(tools.run_report!.takes).safeParse({ from: "2026-12-01", to: "2026-12-22", ...asked }).success;
    expect([takes(seen, { report: "worked" }), takes(seen, { report: "budgets" })]).toEqual([true, false]);
    expect([takes(done, { report: "worked" }), takes(done, { report: "budgets" })]).toEqual([false, true]);
    expect([takes(seen, { report: "recon" }), takes(done, { report: "recon" })]).toEqual([false, false]);
    expect(takes(seen, { report: "worked", project: "P001" })).toBe(false);
    for (const { title, about } of Object.values(seen))
      expect(`${title} ${about}`).not.toMatch(/\b(task|project|timer)/i);
    for (const { title, about } of Object.values(done))
      expect(`${title} ${about}`).not.toMatch(/\b(idle|devices?|screenshot)\b/i);
  });

  it("take only what they know", () => {
    for (const { name, takes } of toolsFor(productWords)) {
      expect(z.strictObject(takes).safeParse({ something: "else" }).success, name).toBe(false);
      expect(() => z.toJSONSchema(z.strictObject(takes)), name).not.toThrow();
    }
    const takes = (tool: string, asked: object) =>
      z.strictObject(toolsFor(productWords).find(({ name }) => name === tool)!.takes).safeParse(asked).success;
    expect(takes("people_on_day", { day: "2026-12-22" })).toBe(true);
    expect(takes("people_on_day", { day: "yesterday" })).toBe(false);
    expect(takes("person_on_day", { person: "1; drop", day: "2026-12-22" })).toBe(false);
    expect(takes("run_report", { report: "salaries", from: "2026-12-01", to: "2026-12-22" })).toBe(false);
  });

  it("none of them deletes, sends or changes settings", () => {
    const names = toolsFor(productWords)
      .map(({ name }) => name)
      .join(" ");
    expect(names).not.toMatch(/delete|remove|send|email|pay|setting|role|password|screenshot|recording|live|export/);
  });

  it("say why something wasn't done", () => {
    expect(whyNot("forbidden")).toBe("This person's role doesn't allow this.");
    expect(whyNot("not_found: task")).toContain("nothing with this name or number");
    expect(whyNot("invalid: assignee")).toBe('"assignee" can\'t be used like this. Check it and try again.');
    expect(whyNot("invalid", "due_on")).toContain('"due_on"');
    expect(whyNot("something_new")).toBe("DayDesk refused this: something_new.");
  });
});

it("the audit trail says which assistant did something for a person", () => {
  const entry = {
    id: "1",
    at: "2026-12-22T06:00:00Z",
    who: "Arjun Menon",
    what: "Task archived",
    detail: null,
    before: null,
    after: null,
  };
  const who = (more: object) => entryRow({ ...entry, via: "screen", ...more }, productWords, "Asia/Kolkata").who;
  expect(who({})).toBe("Arjun Menon");
  expect(who({ via: "ai", assistant: "Claude" })).toBe("Arjun Menon via AI assistant (Claude)");
  expect(who({ via: "console", who: "DayDesk" })).toBe("DayDesk support");
});
