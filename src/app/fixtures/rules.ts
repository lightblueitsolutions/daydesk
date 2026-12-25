import type { ListedRule, RulePage, RulesPage } from "@/modules/rules/rules";
import type { ScopeItem } from "@/modules/scope/scope";

const item = (
  kind: ScopeItem["kind"],
  label: string | null = null,
  side: ScopeItem["side"] = "include",
): ScopeItem => ({ side, kind, label, target_id: label, location_ids: null, places: null });

const rule = (
  sequence: number,
  rest: Omit<ListedRule, "id" | "number" | "is_on" | "state">,
  on = true,
): ListedRule => ({
  id: `${sequence}`,
  number: `RL-0${sequence}`,
  is_on: on,
  state: on ? "active" : "off",
  ...rest,
});
const always = { valid_mode: "always", valid_until: null, conditions: {} } as const;
const never = { last_fired_at: null, last_fired_for: null };

/** The prototype's five rules. */
export const demoRules: RulesPage = {
  may_change: true,
  figures: { active: 4, not_active: 1, waiting: 1, waiting_devices: ["DEV-012"] },
  yesterday: { fired: 14, shots: 9, clips: 2, notices: 3 },
  rules: [
    rule(1, {
      name: "Block shopping sites in work hours",
      type: "web",
      trigger: { what: "Category: Shopping", minutes: 2 },
      scope: [item("team", "Sales"), item("team", "Purchase"), item("team", "Accounts")],
      valid_mode: "while",
      valid_until: null,
      conditions: { shift: true },
      actions: { warn: true, block: true, email_manager: true, push_manager: true },
      people: 14,
      last_fired_at: "2026-12-21T15:02:00+05:30",
      last_fired_for: "Karthik Iyer",
    }),
    rule(2, {
      name: "Record when ICEGATE upload fails",
      type: "word",
      trigger: { what: "Submission failed", apps: "icegate.gov.in" },
      scope: [item("area", "Port Office › Documentation")],
      valid_mode: "until",
      valid_until: "2027-03-31",
      conditions: {},
      actions: { rec: 2, email_manager: true, push_manager: true },
      people: 3,
      last_fired_at: "2026-12-18T11:47:00+05:30",
      last_fired_for: "Anjali Thomas",
    }),
    rule(3, {
      name: "Lock device after 22:00 at warehouse",
      type: "hours",
      trigger: { from: "22:00", to: "06:00" },
      scope: [item("location", "Warehouse"), item("area", "Warehouse › Dispatch", "exclude")],
      ...always,
      actions: { lock: true, shot1: true, email_manager: true, push_manager: true },
      people: 3,
      ...never,
    }),
    rule(4, {
      name: "USB storage alert",
      type: "usb",
      trigger: { kinds: ["storage"] },
      scope: [item("all")],
      ...always,
      actions: { shot1: true, loc: true, push_users: [{ id: "divya", name: "Divya Nair" }] },
      people: 28,
      last_fired_at: "2026-12-20T16:20:00+05:30",
      last_fired_for: "Suresh Babu",
    }),
    rule(
      5,
      {
        name: "Warn on movie sites",
        type: "web",
        trigger: { what: "movies.example", minutes: 1 },
        scope: [item("all")],
        ...always,
        actions: { warn: true },
        people: 28,
        ...never,
      },
      false,
    ),
  ],
};
export const noRules: RulesPage = {
  ...demoRules,
  figures: { active: 0, not_active: 0, waiting: 0, waiting_devices: [] },
  yesterday: { fired: 0, shots: 0, clips: 0, notices: 0 },
  rules: [],
};
/** Long words, one that ended, one that a device fired without a person, and more devices than fit. */
export const oddRules: RulesPage = {
  ...demoRules,
  may_change: false,
  figures: { active: 1, not_active: 1, waiting: 12, waiting_devices: ["DEV-012", "DEV-013", "DEV-014"] },
  rules: [
    {
      ...demoRules.rules[1]!,
      name: "Averyveryverylongnamethatneverbreaksinanyplacewhereitcouldbebrokenupforaphonescreen",
      state: "expired",
      valid_until: "2026-12-20",
      scope: [item("person", null)],
      last_fired_for: null,
    },
    demoRules.rules[4]!,
  ],
};

const company: RulePage["company"] = {
  clipboard: false,
  location: false,
  private_limit: 60,
  channels: { push: true, email: true, sms: false },
};
export const demoRule = (place: number, more: Partial<RulePage> = {}): RulePage => ({
  may_change: true,
  rule: demoRules.rules[place]!,
  company,
  categories: ["Shopping", "Social media", "Video and music"],
  profiles: [{ id: "billing", name: "Billing desk" }],
  devices: [],
  can_push: [
    { id: "divya", name: "Divya Nair" },
    { id: "karthik", name: "Karthik Iyer" },
  ],
  ...more,
});
export const newDemoRule: RulePage = { ...demoRule(0), rule: null };
/** About a profile, seen by someone who has no list of them to choose from. */
export const profileRule = demoRule(0, {
  may_change: false,
  profiles: [],
  rule: {
    ...demoRules.rules[0]!,
    type: "profile",
    trigger: { profile: "keep", part: "listed", minutes: 0 },
    actions: { shot1: true, email_manager: true },
    profile_name: "Averyveryverylongnamethatneverbreaksinanyplacewhereitcouldbe",
  },
});
export const newProfileRule = demoRule(0, {
  rule: {
    ...demoRules.rules[0]!,
    ...{ type: "profile", name: "YouTube at the billing desk" },
    trigger: { profile: "own", part: "unproductive", minutes: 5 },
    actions: { shot1: true, email_manager: true },
    scope: [
      { side: "include", kind: "device", target_id: "3", label: "DEV-003", places: null, location_ids: null },
      { side: "include", kind: "device", target_id: "4", label: "DEV-004", places: null, location_ids: null },
    ],
  },
});
/** It blocks what isn't on the profile, but only on trial yet. */
export const trialRule = demoRule(0, {
  rule: {
    ...newProfileRule.rule!,
    name: "Only billing at the counter",
    trigger: { profile: "own", part: "outside", minutes: 0 },
    actions: { block: true, trial: true, push_manager: true },
  },
  trial: {
    count: 3,
    names: [
      { kind: "site", name: "youtube.com", times: 14, people: 0, devices: 2, last_at: "2026-12-22T09:32:00+05:30" },
      { kind: "app", name: "Scanner Tool", times: 6, people: 1, devices: 1, last_at: "2026-12-21T17:05:00+05:30" },
      {
        ...{ kind: "site", name: "averyveryverylongnamethatneverbreaksinanyplacewhereitcouldbe.example" },
        ...{ times: 1, people: 0, devices: 1, last_at: "2026-12-20T12:00:00+05:30" },
      },
    ],
  },
});
/** The same for real, with a device that can't do it yet. */
export const blockingRule: RulePage = {
  ...trialRule,
  rule: { ...trialRule.rule!, actions: { block: true, push_manager: true } },
  trial: null,
  too_old: ["DEV-003"],
};
/** Everything that can be chosen, chosen. */
export const fullRule = demoRule(0, {
  company: { ...company, location: false, channels: { push: false, email: true, sms: false } },
  rule: {
    ...demoRules.rules[0]!,
    type: "clip",
    trigger: { what: "Price list" },
    conditions: {
      off_shift: true,
      days: [6, 7],
      device_use: ["personal"],
      ownership: ["company"],
      no_timer: true,
      app: "Excel",
    },
    actions: {
      loc: true,
      shots: 5,
      rec: 2,
      push_users: [{ id: "divya", name: "Divya Nair" }],
      email_to: [
        { user: "karthik", name: "Karthik Iyer", email: "karthik@demo.example" },
        { email: "averylongaddressofanauditorwhoworkselsewhere@auditors.example.org" },
      ],
      push_employee: true,
      sms_manager: true,
    },
  },
});
