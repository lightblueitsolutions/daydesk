import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { abilities, ideaGroups, ideasFor, never, toolsOf, type Allowed } from "@/modules/ai/abilities";
import { toolNames, whatOf } from "@/modules/ai/activity";
import { connectorAddress, siteOrigin } from "@/modules/ai/address";
import { whereTo } from "@/modules/ai/allow";
import { aiApps, appOf, readOn } from "@/modules/ai/apps";
import { aboutSignIn, challengeOf, isForUs, isReturnAddress } from "@/modules/ai/oauth";
import { toolsFor, whyNot } from "@/modules/ai/tools";
import { entryRow } from "@/modules/audit/entry";
import { reportNames } from "@/modules/reports/reports";
import { isAppPage, safeNext, signInPage } from "@/modules/sign-in/addresses";
import { ownWords, productWords } from "@/modules/words/words";
import { iconPaths } from "@/ui/icon-paths";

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

describe("the AI apps on the page", () => {
  const link = "https://www.daydesk.in/connect-ai";
  it("have steps that lead to Allow, a plan and a page of their own maker", () => {
    expect(readOn).toMatch(/^2026-\d{2}-\d{2}$/);
    expect(new Set(aiApps.map(({ id }) => id)).size).toBe(aiApps.length);
    for (const { id, plan, steps, help } of aiApps) {
      expect(plan, id).toMatch(/\.$/);
      expect(steps.length, id).toBeGreaterThan(1);
      expect(steps.join(" "), id).toContain("press Allow");
      for (const step of steps) expect(step, id).toMatch(/\.$/);
      if (id !== "other") expect(help, id).toMatch(/^https:\/\/[a-z.]+\//);
    }
  });
  it("are called tried only when they connected to the live site", () => {
    expect(aiApps.filter(({ tried }) => tried).map(({ id }) => id)).toEqual(["claude", "cursor"]);
  });
  it("get the link that the page shows", () => {
    for (const { id, paste } of aiApps) if (paste) expect(paste(link), id).toMatch(new RegExp(` ${link}$`));
    const opens = aiApps.flatMap((app) => (app.opens ? [new URL(app.opens.href(link))] : []));
    expect(opens).toHaveLength(1);
    expect(opens[0]!.protocol).toBe("cursor:");
    expect(JSON.parse(atob(opens[0]!.searchParams.get("config")!))).toEqual({ url: link });
  });
  it.each([
    ["Claude", "claude"],
    ["Claude Code (daydesk)", "claude-code"],
    ["claude-ai", "claude"],
    ["Cursor", "cursor"],
    ["Grok Build", "cursor"],
    ["Grok", "grok"],
    ["ChatGPT", "chatgpt"],
    ["Visual Studio Code", "vscode"],
    ["Gemini CLI MCP Client", "gemini-cli"],
    ["Gemini", "gemini"],
    ["Gemini MCP Client", "gemini"],
    ["Mistral Vibe", "mistral"],
    ["Le Chat", "mistral"],
    ["Google Chat", "other"],
    ["Simple Chat", "other"],
    ["Vibe Kanban", "other"],
    ["Desk Helper", "other"],
    ["", "other"],
  ])("%s is known as %s", (called, id) => expect(appOf(called).id).toBe(id));
});

describe("what the page suggests to ask", () => {
  const everything: Allowed = {
    has: { monitoring: true, work: true },
    rights: ["monitoring.view", "alerts.view", "reports.view"],
    works: true,
    others: true,
    changes: true,
    reports: [...reportNames],
  };
  const ids = (changes: Partial<Allowed> = {}) =>
    ideasFor(productWords, { ...everything, ...changes }).map(({ id }) => id);
  const uses = (changes: Partial<Allowed>) =>
    ideasFor(productWords, { ...everything, ...changes }).flatMap(({ uses }) => uses);

  it("covers every group, names DayDesk, and needs nothing that isn't there", () => {
    const ideas = ideasFor(productWords, everything);
    expect(ideas.length).toBeGreaterThanOrEqual(20);
    expect(new Set(ideas.map(({ id }) => id)).size).toBe(ideas.length);
    expect([...new Set(ideas.map(({ group }) => group))]).toEqual(ideaGroups.map(([group]) => group));
    for (const { id, say, uses, reports, icon } of ideas) {
      expect(say, id).toContain("DayDesk");
      expect(Object.keys(iconPaths), id).toContain(icon);
      expect(uses.includes("run_report"), id).toBe(!!reports);
      // Whatever adds or moves several things asks first.
      if (["notes", "own-notes", "move"].includes(id)) expect(say, id).toMatch(/before you (add|change)/);
    }
  });
  it("leaves out what this person would be refused", () => {
    expect(uses({ changes: false }).filter((tool) => /^(add|change|start|stop)_/.test(tool))).toEqual([]);
    expect(uses({ works: false }).filter((tool) => /task|my_work|project|timer|comment|timesheet/.test(tool))).toEqual(
      [],
    );
    // Whoever sees only themselves is asked nothing about others, even with the rights for it.
    expect(ids({ others: false }).sort()).toEqual(
      ["plan", "overdue", "project", "catch-up", "own-notes", "move", "update", "timer"].sort(),
    );
    expect(ids({ reports: ["productivity"] })).toContain("compare");
    expect(ids({ reports: ["productivity"] })).not.toContain("budgets");
    expect(
      uses({ rights: [], reports: [] }).filter((tool) => /people|person|working|alerts|report/.test(tool)),
    ).toEqual([]);
    // Without anyone else to give a job to, the notes become the person's own.
    expect(ids()).not.toContain("own-notes");
    expect(ids({ rights: [], reports: [] })).toContain("own-notes");
  });
  it("speaks only of the modules that the company has bought, in its own words", () => {
    const said = (allowed: Allowed, words = productWords) =>
      [
        ...ideasFor(words, allowed).flatMap(({ title, say, with: tools }) => [title, say, ...tools]),
        ...never(allowed.has),
        ...toolsOf(words, allowed).map(({ name }) => abilities(words, allowed.reports.length)[name]),
      ].join(" ");
    const monitor = said({ ...everything, has: { monitoring: true, work: false }, works: false });
    expect(monitor).not.toMatch(/\b(tasks?|projects?|timers?|timesheets?|budgets?|estimated?)\b/i);
    const work = said({ ...everything, has: { monitoring: false, work: true }, rights: ["reports.view"] });
    expect(work).not.toMatch(/\b(idle|devices?|screenshots?|alerts?|websites?|printed|my day)\b/i);
    const own = said(everything, ownWords([{ word: "task", singular: "Job", plural: "Jobs" }]));
    expect(own).not.toMatch(/\btasks?\b/i);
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
