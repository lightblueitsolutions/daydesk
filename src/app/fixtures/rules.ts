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
  can_push: [
    { id: "divya", name: "Divya Nair" },
    { id: "karthik", name: "Karthik Iyer" },
  ],
  ...more,
});
export const newDemoRule: RulePage = { ...demoRule(0), rule: null };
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
