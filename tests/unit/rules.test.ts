import { describe, expect, it } from "vitest";
import { alertName, alertText, alertTitle } from "@/modules/alerts/alerts";
import { ruleEvent } from "@/modules/messages/events";
import { unknownIn } from "@/modules/messages/wording";
import { emailFrom, pushFrom, type Waiting } from "@/modules/messages/written";
import { noticeWords } from "@/modules/notices/bell";
import { firedWords, problemsIn, sentence, startOf, validWords, type RuleWords } from "@/modules/rules/rules";
import type { ScopeItem } from "@/modules/scope/scope";
import { ownWords, productWords } from "@/modules/words/words";

const item = (side: ScopeItem["side"], kind: ScopeItem["kind"], label: string | null, places: string[] | null = null) =>
  ({ side, kind, label, places, target_id: label, location_ids: null }) satisfies ScopeItem;
const all = [item("include", "all", null)];
const rule = (more: Partial<RuleWords>): RuleWords => ({
  trigger: {},
  scope: all,
  valid_mode: "always",
  valid_until: null,
  conditions: {},
  actions: { warn: true },
  ...more,
});
const say = (more: Partial<RuleWords>) => sentence(rule(more), productWords);

describe("a rule as one sentence", () => {
  it("says who, what, what happens and how long", () => {
    expect(
      say({
        type: "web",
        trigger: { what: "Category: Shopping", minutes: 2 },
        scope: [item("include", "team", "Sales"), item("include", "team", "Accounts")],
        valid_mode: "while",
        conditions: { shift: true },
        actions: { warn: true, block: true, email_manager: true, push_manager: true },
      }),
    ).toBe(
      "When anyone in Team: Sales + Team: Accounts uses Category: Shopping for 2 min, warn the employee on screen, block the site or app, email their reporting manager, send a push notification to their reporting manager. Valid only during shift hours.",
    );
  });

  it("names those who are left out", () => {
    expect(
      say({
        type: "hours",
        trigger: { from: "22:00", to: "06:00" },
        scope: [item("include", "location", "Warehouse"), item("exclude", "area", "Warehouse › Dispatch")],
        actions: { lock: true, shot1: true },
      }),
    ).toBe(
      "When anyone in Location: Warehouse, except Area: Warehouse › Dispatch, uses the device between 22:00 and 06:00, take one screenshot, lock the device. Valid with no end date.",
    );
  });

  it("doesn't say 'anyone in' before a person", () => {
    expect(say({ type: "idle", trigger: { minutes: 30 }, scope: [item("include", "person", "Karthik Iyer")] })).toMatch(
      /^When Karthik Iyer is idle more than 30 min, /,
    );
  });

  it.each([
    ["web", { what: "youtube.com", minutes: 0 }, "opens youtube.com"],
    [
      "word",
      { what: "Submission failed", apps: "icegate.gov.in" },
      'has "Submission failed" on screen in icegate.gov.in',
    ],
    [
      "profile",
      { profile: "own", part: "unproductive", minutes: 5 },
      "uses something that their productivity profile marks unproductive for 5 min",
    ],
    [
      "profile",
      { profile: "company", part: "outside", minutes: 0 },
      "opens something outside the profile for the whole company",
    ],
    ["late", { minutes: 15 }, "starts more than 15 min late or leaves more than 15 min early"],
    ["usb", { kinds: ["storage", "printing"] }, "uses a USB drive or a printer"],
    ["signin", { tries: 3, minutes: 10 }, "has 3 failed Windows sign-ins in 10 min"],
    ["priv", { minutes: 60 }, "goes over 60 min of Private time in a day"],
    ["offline", { minutes: 15 }, "has a device silent for 15 min in shift"],
    ["pattern", { minutes: 10 }, "seems not to be the usual person at their device for 10 min"],
    ["tamper", { kinds: ["stopped", "removal"] }, "has DayDesk stopped or a removal of DayDesk tried on their device"],
    ["clip", { what: "Price list" }, 'copies "Price list" to the clipboard'],
  ] as const)("%s", (type, trigger, words) => {
    expect(say({ type, trigger: trigger as never })).toBe(
      `When anyone in the company ${words}, warn the employee on screen. Valid with no end date.`,
    );
  });

  it("names the people and addresses that it tells", () => {
    const karthik = { id: "1", name: "Karthik Iyer" };
    expect(
      say({
        type: "usb",
        trigger: { kinds: ["storage"] },
        valid_mode: "until",
        valid_until: "2027-03-31",
        actions: {
          shots: 5,
          rec: 2,
          push_users: [karthik],
          email_to: [{ user: karthik.id, name: karthik.name, email: "k@example.com" }, { email: "audit@example.org" }],
          push_employee: true,
          sms_manager: true,
        },
      }),
    ).toBe(
      "When anyone in the company uses a USB drive, take a screenshot every minute for 5 min, record the screen for 2 min, send a push notification to Karthik Iyer, email Karthik Iyer and audit@example.org, send a push notification to the employee, send an SMS to their reporting manager. Valid until 31 Mar 2027.",
    );
  });

  it("says every condition, in the company's own words", () => {
    const words = ownWords([{ word: "task", singular: "Job", plural: "Jobs" }]);
    expect(
      sentence(
        rule({
          type: "idle",
          trigger: { minutes: 30 },
          valid_mode: "while",
          conditions: {
            off_shift: true,
            days: [6, 7],
            device_use: ["personal", "shared"],
            ownership: ["company"],
            no_timer: true,
            app: "Excel",
          },
        }),
        words,
      ),
    ).toMatch(
      /Valid only outside shift hours and on Saturday and Sunday and on one-person or shared devices and on Company-owned devices and when no job timer is running and when Excel is open\.$/,
    );
  });

  it("names the profile that it watches, and the device that it is for", () => {
    const about = { type: "profile", trigger: { profile: "1", part: "listed", minutes: 2 } } as const;
    expect(
      say({
        ...about,
        profile_name: "Keep away",
        scope: [item("include", "device", "DEV-003"), item("include", "device", "DEV-004")],
      }),
    ).toMatch(
      /^When anyone at Device: DEV-003 \+ Device: DEV-004 uses something that is on the profile "Keep away" for 2 min, /,
    );
    expect(say(about)).toContain("on a profile you can't see for 2 min");
  });

  it("says whether it blocks or asks, and that a trial does nothing yet", () => {
    const about = { type: "profile", trigger: { profile: "own", part: "outside", minutes: 0 } } as const;
    expect(say({ ...about, actions: { block: true } })).toMatch(
      /opens something outside their productivity profile, block the site or app\. Valid with no end date\.$/,
    );
    expect(say({ ...about, actions: { ask: true, trial: true } })).toMatch(
      /, ask on screen whether it should be added\. Valid .* On trial: none of this is done yet, DayDesk only lists when it would be\.$/,
    );
  });

  it("has dots where something is still open", () => {
    expect(say({ scope: [], actions: {} })).toBe("When anyone in scope …, …. Valid with no end date.");
  });
});

it("says in the list how long a rule holds", () => {
  expect(validWords({ valid_mode: "until", valid_until: "2027-03-31" })).toBe("Until 31 Mar 2027");
  expect(validWords({ valid_mode: "while", valid_until: null })).toBe("Conditional");
  expect(validWords({ valid_mode: "always", valid_until: null })).toBe("No end date");
});

describe("what a new rule starts with", () => {
  it.each([
    ["web", { what: "", minutes: 2 }],
    ["profile", { profile: "own", part: "unproductive", minutes: 5 }],
    ["idle", { minutes: 30 }],
    ["late", { minutes: 15 }],
    ["hours", { from: "22:00", to: "06:00" }],
    ["usb", { kinds: [] }],
    ["signin", { tries: 3, minutes: 10 }],
    ["priv", { minutes: 45 }],
    ["offline", { minutes: 15 }],
    ["pattern", { minutes: 10 }],
  ] as const)("%s", (type, start) => expect(startOf(type, 45)).toEqual(start));
});

describe("what stops a rule from being saved", () => {
  const good = { name: "USB drives", rule: rule({ type: "usb", trigger: { kinds: ["storage"] } }) };
  const problems = (name: string, more: Partial<RuleWords>, left = "") =>
    problemsIn(name, { ...good.rule, ...more }, { left, waiting: false });

  it("nothing, when all is filled in", () => expect(problems("USB drives", {})).toEqual([]));

  it("everything at once, for an empty one", () =>
    expect(problems(" ", { type: undefined, scope: [], actions: {} })).toEqual([
      "Give the rule a name.",
      "Pick a type (block 1).",
      "Add who it applies to (block 3).",
      "Tick at least one action (block 5).",
    ]));

  it.each<[string, Partial<RuleWords>]>([
    ["Fill in what triggers it (block 2).", { type: "web", trigger: { what: " ", minutes: 2 } }],
    ["The minutes must be from 0 to 720 (block 2).", { type: "web", trigger: { what: "x.com", minutes: 721 } }],
    ["The minutes must be from 1 to 720 (block 2).", { type: "idle", trigger: {} }],
    ["Pick a profile (block 2).", { type: "profile", trigger: { minutes: 5 } }],
    [
      'Pick which profile: "Everything it lists" would be all that people should use (block 2).',
      { type: "profile", trigger: { profile: "own", part: "listed", minutes: 5 } },
    ],
    ["The minutes must be from 0 to 720 (block 2).", { type: "profile", trigger: { profile: "own", minutes: -1 } }],
    [
      "It can block or ask, not both. Blocked things can be asked for as well (block 5).",
      { type: "profile", trigger: { profile: "own", minutes: 0 }, actions: { block: true, ask: true } },
    ],
    ["Tick at least one device kind (block 2).", { trigger: { kinds: [] } }],
    ["Tick at least one thing to watch for (block 2).", { type: "tamper", trigger: { kinds: [] } }],
    [
      "Type at least 3 letters of an app that is blocked (block 2).",
      { type: "web", trigger: { what: "ex", minutes: 0 }, actions: { block: true } },
    ],
    [
      "DayDesk itself can't be blocked (block 2).",
      { type: "web", trigger: { what: "Work.DayDesk.in", minutes: 0 }, actions: { block: true } },
    ],
    ["Type the word or number to watch for (block 2).", { type: "clip", trigger: { what: "" } }],
    ["The two times must differ (block 2).", { type: "hours", trigger: { from: "22:00", to: "22:00" } }],
    ["Pick the last day (block 4).", { valid_mode: "until" }],
    ["Tick at least one condition (block 4).", { valid_mode: "while" }],
    ["Pick at least one day (block 4).", { valid_mode: "while", conditions: { days: [] } }],
    ["Type the app that must be open (block 4).", { valid_mode: "while", conditions: { app: "" } }],
    [
      "It can't be during and outside shift hours at the same time (block 4).",
      { valid_mode: "while", conditions: { shift: true, off_shift: true } },
    ],
    [
      'Pick at least one user, or untick "Push notification to chosen users" (block 5).',
      { actions: { push_users: [] } },
    ],
    [
      'Add at least one person or email address, or untick "Email to people or addresses you choose" (block 5).',
      { actions: { email_to: [] } },
    ],
    ["Screenshots can go on for 1 to 30 minutes (block 5).", { actions: { shots: 31 } }],
    ["A recording can take 1 to 10 minutes (block 5).", { actions: { rec: 0 } }],
  ])("%s", (problem, more) => expect(problems("USB drives", more)).toEqual([problem]));

  it("half an address that is still in the box", () =>
    expect(problems("USB drives", { actions: { email_to: [{ email: "a@example.org" }] } }, "kart")).toEqual([
      '"kart" is not a person or a full email address (block 5).',
    ]));

  it("nothing when a whole address was left in the email box", () =>
    expect(problems("USB drives", { actions: { email_to: [] } }, " new@example.org ")).toEqual([]));

  it("someone who was ticked and not added", () =>
    expect(problemsIn("USB drives", good.rule, { left: "", waiting: true })).toEqual([
      "You ticked something but didn't add it. Add it, or press Cancel there (block 3).",
    ]));
});

describe("what happened when a rule fired", () => {
  it.each([
    [{ rule_type: "web", what: "amazon.in", minutes: 2 }, "used amazon.in for 2 min"],
    [{ rule_type: "web", what: "amazon.in", minutes: 0 }, "opened amazon.in"],
    [{ rule_type: "web", what: "a.in", minutes: 0, block: "done" }, "tried to open a.in, which is blocked"],
    [{ rule_type: "web", what: "a.in", minutes: 2, block: "done" }, "used a.in for 2 min, and it was blocked then"],
    [{ rule_type: "web", what: "a.in", minutes: 2, block: "again" }, "tried to open a.in, which is blocked"],
    [
      { rule_type: "web", what: "a.in", minutes: 0, block: "failed" },
      "opened a.in, which couldn't be blocked there, so this alert was sent instead",
    ],
    [
      { rule_type: "web", what: "a.in", minutes: 2, block: "failed" },
      "opened a.in, which couldn't be blocked there, so this alert was sent instead",
    ],
    [
      { rule_type: "web", what: "Tor Browser", minutes: 0, block: "unseen" },
      "used Tor Browser, where blocked sites can't be seen, so this alert was sent instead",
    ],
    [{ rule_type: "web", minutes: 2 }, "used a site or app that this rule names for 2 min"],
    [
      { rule_type: "profile", what: "youtube.com", minutes: 5, part: "unproductive", whose: "own" },
      "used youtube.com for 5 min, which their productivity profile marks unproductive",
    ],
    [
      { rule_type: "profile", what: "Solitaire", minutes: 0, part: "outside", whose: "own" },
      "opened Solitaire, which isn't what their productivity profile allows",
    ],
    [
      { rule_type: "profile", what: "facebook.com", minutes: 0, part: "listed", whose: "chosen" },
      "opened facebook.com, which is on a productivity profile that this rule watches",
    ],
    ...(
      [
        ["done", "tried to open Solitaire, which isn't what their productivity profile allows, and it was blocked"],
        ["again", "tried to open Solitaire, which isn't what their productivity profile allows, and it was blocked"],
        [
          "failed",
          "opened Solitaire, which isn't what their productivity profile allows, and it couldn't be blocked there",
        ],
        ["ask", "opened Solitaire, which isn't what their productivity profile allows"],
        ["unseen", "used Solitaire, where websites can't be seen, so this alert was sent instead"],
      ] as const
    ).map(
      ([block, words]) =>
        [{ rule_type: "profile", what: "Solitaire", minutes: 0, part: "outside", whose: "own", block }, words] as [
          Record<string, string | number>,
          string,
        ],
    ),
    [
      { rule_type: "profile", what: "Solitaire", minutes: 5, part: "unproductive", whose: "own", block: "done" },
      "used Solitaire for 5 min, which their productivity profile marks unproductive, and it was blocked",
    ],
    [{ rule_type: "late", minutes: 15, part: "late" }, "started more than 15 min late"],
    [{ rule_type: "late", minutes: 15, part: "early" }, "finished more than 15 min early"],
    [{ rule_type: "usb", what: "SanDisk Ultra" }, "used SanDisk Ultra"],
    [{ rule_type: "tamper", part: "removal" }, "had a removal of DayDesk tried"],
    [{ rule_type: "tamper", part: "stopped" }, "had DayDesk stopped"],
  ])("%j", (detail, words) => expect(firedWords({ detail })).toBe(words));

  it("never repeats the word that was seen or copied", () => {
    for (const rule_type of ["word", "clip"])
      expect(firedWords({ detail: { rule_type, what: "Salary" } })).not.toContain("Salary");
  });
});

const alert = {
  type: "rule",
  at: "2026-12-21T09:32:00Z",
  who: "Karthik Iyer",
  device: "DEV-011",
  count: 1,
  detail: { rule: "Shopping sites", number: "RL-01", rule_type: "web", what: "amazon.in", minutes: 2 },
};

describe("the alert of a rule", () => {
  it("has the name of the rule", () => {
    expect(alertTitle(alert, productWords)).toBe("Shopping sites: Karthik Iyer");
    expect(alertName("rule", productWords)).toBe("Rule");
  });
  it("says what happened, and how often", () => {
    expect(alertText(alert, productWords)).toBe("Used amazon.in for 2 min");
    expect(alertText({ ...alert, count: 3 }, productWords)).toBe("Used amazon.in for 2 min · 3 times");
  });
});

describe("what a rule sends", () => {
  const waiting: Waiting = {
    id: "1",
    channel: "push",
    event: "rule_fired",
    message: "rule.fired",
    email: "rahul@mail.test",
    name: "Rahul",
    company: "Test Traders",
    zone: "Asia/Kolkata",
    words: [],
    facts: {
      ...alert,
      own_event: "rule.RL-01",
      display_name: "Karthik",
      employee_id: "DEX-0110",
      manager: "Rahul Nair",
      location: "Head Office",
      area: "Sales",
    },
    link: "/mon-alerts?alert=1",
    at: "2026-12-21T09:33:00Z",
    wording: null,
    browsers: null,
  };
  const site = "http://site.test";
  const without = (...names: string[]) =>
    Object.fromEntries(Object.entries(waiting.facts).filter(([name]) => !names.includes(name)));

  it("by push", () =>
    expect(pushFrom(waiting, site)).toMatchObject({
      title: "Shopping sites",
      body: "Karthik · DEX-0110 used amazon.in for 2 min on DEV-011 at 15:02.",
      link: "http://site.test/mon-alerts?alert=1",
    }));

  it("by email", () => {
    const { subject, text } = emailFrom({ ...waiting, channel: "email" }, site);
    expect(subject).toBe("Rule alert: Shopping sites · Karthik · DEX-0110");
    expect(text).toContain("Hello Rahul,");
    expect(text).toContain(
      "Karthik Iyer (DEX-0110) used amazon.in for 2 min on DEV-011 at Head Office, 21 Dec 2026 15:02.",
    );
    expect(text).toContain("Open it in DayDesk: http://site.test/mon-alerts?alert=1");
  });

  it("to the person it is about", () =>
    expect(pushFrom({ ...waiting, event: "rule_reminder", message: "rule.reminder" }, site)).toMatchObject({
      title: "A reminder from Test Traders",
      body: "Please keep to the work policy on this computer. Tap to see the rule.",
    }));

  it("in the company's own words", () => {
    const wording = { title: "{{rule_name}}", body: "{{employee_name}} of {{area_name}}, {{manager_name}}" };
    expect(pushFrom({ ...waiting, wording }, site).body).toBe("Karthik Iyer of Sales, Rahul Nair");
  });

  it("about someone without an employee ID, and about a device that nobody is known on", () => {
    const email = (facts: object) => emailFrom({ ...waiting, channel: "email", facts: { ...facts } }, site);
    expect(email(without("employee_id", "display_name")).text).toContain("Karthik Iyer used amazon.in");
    const nobody = email(without("employee_id", "display_name", "who"));
    expect(nobody.subject).toBe("Rule alert: Shopping sites · Someone");
    expect(nobody.text).toContain("Someone used amazon.in for 2 min on DEV-011");
  });

  it("stands in the bell", () => {
    const say = (event: string) => {
      const said = noticeWords(
        { id: "1", at: alert.at, event, facts: waiting.facts as never, link: "/", seen: false },
        { timeZone: "Asia/Kolkata", now: new Date("2026-12-22T10:00:00Z"), words: productWords },
      )!;
      return [said.title, said.detail];
    };
    expect(say("rule_fired")).toEqual(["Shopping sites: Karthik Iyer", "Used amazon.in for 2 min on DEV-011"]);
    expect(say("rule_reminder")).toEqual([
      "A reminder from your company",
      "Shopping sites · please keep to the work policy on this computer",
    ]);
  });
});

it("a rule has a place of its own in Template Master, with words for four messages", () => {
  const event = ruleEvent({ key: "rule.RL-01", name: "Shopping sites" });
  expect(event).toMatchObject({ name: "Rule: Shopping sites", type: "Rules", locked: false });
  expect(event.channels).toEqual(["push", "email", "sms", "push_employee"]);
  for (const channel of event.channels) {
    const wording = event.wording[channel]!;
    expect(unknownIn(event, wording)).toEqual([]);
    expect(wording.body).not.toBe("");
  }
});
