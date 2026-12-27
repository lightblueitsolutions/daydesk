import { day } from "@/lib/formats";
import type { AlertFacts } from "@/modules/alerts/alerts";
import { isAddress, type Chosen } from "@/modules/email-box/chosen";
import type { DeviceChoice } from "@/modules/profiles/list";
import { itemWords, type ScopeItem } from "@/modules/scope/scope";
import type { Words } from "@/modules/words/words";
import type { IconName } from "@/ui/icon";

export const rulesPage = "/mon-rules";
export const newRule = "/rule-new";
export const ruleAddress = (number: string) => `/rule-${number}`;

/** The 13 things that a rule can watch for (03-screens.md section 8.1). */
export const ruleTypes = {
  web: ["Website or app used", "globe", "A site, app or category is used for a set time"],
  profile: [
    "Used something outside the profile",
    "layers",
    "Unproductive apps, anything that isn't on the productivity profile, or everything one profile lists",
  ],
  word: ["Word seen on screen", "search", "A word or phrase appears on screen (read on the device)"],
  idle: ["Idle too long", "clock", "No keyboard or mouse for longer than a limit"],
  late: ["Late start or early finish", "calendar", "First or last activity outside the shift, after grace"],
  hours: ["Activity outside working hours", "moon", "The device is used before or after set hours"],
  usb: ["USB device or printing", "upload", "A USB drive, printer or scanner is used"],
  signin: ["Failed Windows sign-ins", "key", "Wrong passwords on the device in a short time"],
  priv: ["Private time over the limit", "eye-off", "Private time passes the daily limit (Interactive only)"],
  offline: ["Device offline or silent", "power", "The device stops reporting during working hours"],
  pattern: [
    "Someone else may be on this device",
    "users",
    "Typing and mouse habits stop matching the usual person (one-person and multi-user devices)",
  ],
  tamper: [
    "DayDesk stopped or removal tried",
    "shield",
    "The DayDesk program is stopped or blocked, or someone tries to remove it",
  ],
  clip: ["Word copied to the clipboard", "document", "A chosen word or number is copied (needs clipboard logging on)"],
} as const satisfies Record<string, readonly [string, IconName, string]>;
export type RuleType = keyof typeof ruleTypes;
export const typeNames = Object.keys(ruleTypes) as RuleType[];

/** Which part of a profile a rule watches for. */
export const profileParts = {
  unproductive: ["What it marks unproductive", "For example YouTube on a billing device."],
  outside: [
    "Everything outside it",
    "Whatever the profile doesn't name, and what it marks unproductive. Windows' own parts, DayDesk and an empty browser never count.",
  ],
  listed: [
    "Everything it lists",
    "Each name on it, whatever its mark. For a profile that is a list of things to keep away from.",
  ],
} as const;
export type ProfilePart = keyof typeof profileParts;
/** The address of a new rule about a profile. Without an ID it is the company's list. */
export const ruleWithProfile = (id: string | null) => `${newRule}?profile=${id ?? "company"}`;

export type Trigger = {
  what?: string;
  /** "own" is the one that decides for each person or device, and "company" the company's list. */
  profile?: string;
  part?: ProfilePart;
  /** For "Late start or early finish" it is the grace. */
  minutes?: number;
  apps?: string;
  from?: string;
  to?: string;
  kinds?: string[];
  tries?: number;
};
export const kindNames: Partial<Record<RuleType, Record<string, string>>> = {
  usb: { storage: "USB storage", printing: "Printing", scanning: "Scanning" },
  tamper: { stopped: "Stopped", blocked: "Blocked by antivirus or firewall", removal: "Removal attempted" },
};

export type Conditions = {
  shift?: boolean;
  off_shift?: boolean;
  /** Monday is 1. */
  days?: number[];
  device_use?: string[];
  ownership?: string[];
  no_timer?: boolean;
  app?: string;
};
export const dayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const deviceUses = { personal: "One person", multi_user: "Several people", shared: "Shared" } as const;
const kindsOfUse = { personal: "one-person", multi_user: "multi-user", shared: "shared" } as const;
export const ownerships = { company: "Company-owned", employee: "Employee-owned" } as const;
/** In the order of the editor. */
export const conditionNames = (words: Words): [keyof Conditions, string][] => [
  ["shift", "during shift hours"],
  ["off_shift", "outside shift hours"],
  ["days", "on chosen days"],
  ["device_use", "by how the device is used"],
  ["ownership", "on chosen device ownership"],
  ["no_timer", `when no ${words.task.one} timer is running`],
  ["app", "when a chosen app is open"],
];

export type Named = { id: string; name: string };
export type Actions = {
  loc?: boolean;
  shot1?: boolean;
  /** Minutes. */
  shots?: number;
  rec?: number;
  warn?: boolean;
  block?: boolean;
  /** Only about a profile: a window asks whether it should be added. */
  ask?: boolean;
  /** Only with one of these two: nothing is done yet, and what would have been is listed. */
  trial?: boolean;
  lock?: boolean;
  email_manager?: boolean;
  push_manager?: boolean;
  push_users?: Named[];
  email_to?: Chosen[];
  push_employee?: boolean;
  sms_manager?: boolean;
};
/** The trial isn't an action of its own. */
export type ActionName = Exclude<keyof Actions, "trial">;
/** Whether a rule holds people to a profile, for real or on trial. */
export const holdsBack = ({ type, actions }: Pick<RuleWords, "type" | "actions">) =>
  type === "profile" && Boolean(actions.block || actions.ask);
export const actionNames: Record<ActionName, [string, IconName]> = {
  // words-ok: where the device is on the map
  loc: ["Capture location now", "pin"],
  shot1: ["Take one screenshot", "capture"],
  shots: ["Take a screenshot every minute", "capture"],
  rec: ["Start a screen recording", "record"],
  warn: ["Warn the employee on screen", "warning"],
  block: ["Block the site or app", "lock"],
  ask: ["Ask on screen whether it should be added", "message"],
  lock: ["Lock the device", "lock"],
  email_manager: ["Email their reporting manager", "mail"],
  push_manager: ["Push notification to their reporting manager", "bell"],
  push_users: ["Push notification to chosen users", "users"],
  email_to: ["Email to people or addresses you choose", "mail"],
  push_employee: ["Push notification to the employee", "message"],
  sms_manager: ["SMS to their reporting manager", "message"],
};
export const onTheDevice: ActionName[] = ["loc", "shot1", "shots", "rec", "warn", "block", "ask", "lock"];
export const tellSomeone: ActionName[] = [
  "email_manager",
  "push_manager",
  "push_users",
  "email_to",
  "push_employee",
  "sms_manager",
];
/** Left out, without a word, for someone in Background mode. */
export const interactiveOnly: ActionName[] = ["warn", "push_employee"];

/** What a rule says, saved or not. */
export type RuleWords = {
  type?: RuleType;
  trigger: Trigger;
  scope: ScopeItem[];
  valid_mode: "always" | "until" | "while";
  valid_until: string | null;
  conditions: Conditions;
  actions: Actions;
  /** Of the profile that the trigger names by its ID. Nothing for someone who doesn't see that profile. */
  profile_name?: string | null;
};
export type Rule = RuleWords & {
  id: string;
  number: string;
  name: string;
  type: RuleType;
  is_on: boolean;
  state: "active" | "off" | "expired";
};
export type ListedRule = Rule & {
  people: number;
  /** The last time that the reader may know of. It is never about themselves. */
  last_fired_at: string | null;
  /** Nothing when it was a device. */
  last_fired_for: string | null;
};
export type RulesPage = {
  may_change: boolean;
  figures: { active: number; not_active: number; waiting: number; waiting_devices: string[] };
  yesterday: { fired: number; shots: number; clips: number; notices: number };
  rules: ListedRule[];
};
export type RulePage = {
  may_change: boolean;
  rule: Rule | null;
  company: {
    clipboard: boolean;
    location: boolean;
    private_limit: number;
    channels: Record<"push" | "email" | "sms", boolean>;
  };
  categories: string[];
  /** What a rule on trial would have blocked in the last 7 days, the most often first. */
  trial?: { count: number; names: Tried[] } | null;
  /** Devices whose version of the program can't block or ask by profile yet. */
  too_old?: string[] | null;
  /** To choose from. Nothing for someone who can't change rules. */
  profiles?: Named[];
  devices?: DeviceChoice[];
  can_push: Named[];
};
export type Tried = {
  kind: "app" | "site";
  name: string;
  times: number;
  people: number;
  devices: number;
  last_at: string;
};
export type RulePreview = {
  people: number;
  devices: number;
  /** Those of the devices that have no person. The site of a moment ago doesn't say it. */
  shared?: number;
  /** Those that can't block or ask by profile yet. */
  too_old?: number;
  background: number;
  /** The first few of them. */
  offline: string[];
  offline_count: number;
  /** Devices on which only the selected Windows accounts are monitored. */
  only_selected: number;
  no_manager: number;
  /** Nothing where only the device could have said. */
  would_have_fired: number | null;
};

const either = new Intl.ListFormat("en-GB", { type: "disjunction" });
const both = new Intl.ListFormat("en-GB");

const kindWords: Record<string, string> = { storage: "a USB drive", printing: "a printer", scanning: "a scanner" };
/** "their productivity profile", or the one that the rule names. */
const listWords = (profile: string | undefined, name?: string | null) =>
  profile === "own"
    ? "their productivity profile"
    : profile === "company"
      ? "the profile for the whole company"
      : name
        ? `the profile "${name}"`
        : "a profile you can't see";
const triggers: Record<RuleType, (trigger: Trigger, profileName?: string | null) => string> = {
  web: ({ what, minutes = 0 }) =>
    minutes ? `uses ${what || "a chosen site or app"} for ${minutes} min` : `opens ${what || "a chosen site or app"}`,
  profile: ({ profile, part, minutes = 0 }, name) => {
    const list = listWords(profile, name);
    const what = {
      unproductive: `something that ${list} marks unproductive`,
      outside: `something outside ${list}`,
      listed: `something that is on ${list}`,
    }[part ?? "unproductive"];
    return minutes ? `uses ${what} for ${minutes} min` : `opens ${what}`;
  },
  word: ({ what, apps }) => `has "${what || "…"}" on screen${apps ? ` in ${apps}` : ""}`,
  idle: ({ minutes }) => `is idle more than ${minutes ?? "…"} min`,
  late: ({ minutes }) => `starts more than ${minutes ?? "…"} min late or leaves more than ${minutes ?? "…"} min early`,
  hours: ({ from, to }) => `uses the device between ${from || "…"} and ${to || "…"}`,
  usb: ({ kinds = [] }) => `uses ${either.format(kinds.map((kind) => kindWords[kind]!)) || "a USB device or printer"}`,
  signin: ({ tries, minutes }) => `has ${tries ?? "…"} failed Windows sign-ins in ${minutes ?? "…"} min`,
  priv: ({ minutes }) => `goes over ${minutes ?? "…"} min of Private time in a day`,
  offline: ({ minutes }) => `has a device silent for ${minutes ?? "…"} min in shift`,
  pattern: ({ minutes }) => `seems not to be the usual person at their device for ${minutes ?? "…"} min`,
  tamper: ({ kinds = [] }) =>
    kinds.length
      ? `has ${either.format(kinds.map((kind) => ({ stopped: "DayDesk stopped", blocked: "DayDesk blocked", removal: "a removal of DayDesk tried" })[kind]!))} on their device`
      : "has something done to DayDesk on their device",
  clip: ({ what }) => `copies "${what || "…"}" to the clipboard`,
};

const actionWords = (actions: Actions) =>
  [...onTheDevice, ...tellSomeone]
    .filter((name) => actions[name])
    .map((name) => {
      const named = (some: string[], nobody: string) => (some.length ? both.format(some) : nobody);
      switch (name) {
        case "shots":
          return `take a screenshot every minute for ${actions.shots || "…"} min`;
        case "rec":
          return `record the screen for ${actions.rec || "…"} min`;
        case "push_manager":
        case "push_employee":
          return `send a push notification to ${name === "push_manager" ? "their reporting manager" : "the employee"}`;
        case "push_users":
          return `send a push notification to ${named(
            actions.push_users!.map((one) => one.name),
            "chosen users",
          )}`;
        case "email_to":
          return `email ${named(
            actions.email_to!.map((one) => ("user" in one ? one.name : one.email)),
            "the people you choose",
          )}`;
        case "sms_manager":
          return "send an SMS to their reporting manager";
        default: {
          const [words] = actionNames[name];
          return words[0]!.toLowerCase() + words.slice(1);
        }
      }
    });

const daysOf = (days: number[]) => both.format([...days].sort().map((one) => dayNames[one - 1]!));
const conditionWords = ({ days, device_use, ownership, app, ...rest }: Conditions, words: Words) => [
  ...(rest.shift ? ["during shift hours"] : []),
  ...(rest.off_shift ? ["outside shift hours"] : []),
  ...(days ? [`on ${days.length ? daysOf(days) : "chosen days"}`] : []),
  ...(device_use
    ? [`on ${either.format(device_use.map((use) => kindsOfUse[use as keyof typeof kindsOfUse])) || "chosen"} devices`]
    : []),
  ...(ownership
    ? [`on ${either.format(ownership.map((one) => ownerships[one as keyof typeof ownerships])) || "chosen"} devices`]
    : []),
  ...(rest.no_timer ? [`when no ${words.task.one} timer is running`] : []),
  ...(app !== undefined ? [`when ${app || "a chosen app"} is open`] : []),
];

function covered(scope: ScopeItem[], words: Words) {
  const named = (side: ScopeItem["side"]) => scope.filter((item) => item.side === side);
  const [include, exclude] = [named("include"), named("exclude")];
  if (!include.length) return "anyone in scope";
  const said = include.some(({ kind }) => kind === "all")
    ? "anyone in the company"
    : `${include.every(({ kind }) => kind === "person") ? "" : include.every(({ kind }) => kind === "device") ? "anyone at " : "anyone in "}${include.map((item) => itemWords(item, words)).join(" + ")}`;
  return said + (exclude.length ? `, except ${exclude.map((item) => itemWords(item, words)).join(", ")},` : "");
}

/** The whole rule as one sentence. It is exactly what the rule does. */
export function sentence(rule: RuleWords, words: Words) {
  const { type, trigger, scope, valid_mode, valid_until, conditions, actions, profile_name } = rule;
  const does = actionWords(actions).join(", ") || "…";
  const valid = {
    always: () => "with no end date",
    until: () => `until ${valid_until ? day(valid_until) : "…"}`,
    while: () => `only ${conditionWords(conditions, words).join(" and ") || "…"}`,
  }[valid_mode]();
  const trial = actions.trial ? " On trial: none of this is done yet, DayDesk only lists when it would be." : "";
  return `When ${covered(scope, words)} ${type ? triggers[type](trigger, profile_name) : "…"}, ${does}. Valid ${valid}.${trial}`;
}

export const validWords = ({ valid_mode, valid_until }: Pick<Rule, "valid_mode" | "valid_until">) =>
  valid_mode === "until" ? `Until ${day(valid_until!)}` : valid_mode === "while" ? "Conditional" : "No end date";

/** What happened when a rule fired, to follow a person's name. A word that was seen or copied is never in it. */
export function firedWords({ detail = {} }: Pick<AlertFacts, "detail">) {
  const { rule_type, what, minutes, part, from, to, tries, block, whose } = detail;
  const phrases: Record<RuleType, () => string> = {
    web: () => {
      const site = what ?? "a site or app that this rule names";
      const did = Number(minutes) ? `used ${site} for ${minutes} min` : `opened ${site}`;
      if (block === "unseen")
        return `used ${what ?? "a browser or VPN"}, where blocked sites can't be seen, so this alert was sent instead`;
      if (block === "failed") return `opened ${site}, which couldn't be blocked there, so this alert was sent instead`;
      if (block === "again" || (block && !Number(minutes))) return `tried to open ${site}, which is blocked`;
      return block ? `${did}, and it was blocked then` : did;
    },
    profile: () => {
      const name = what ?? "something";
      const list = whose === "own" ? "their productivity profile" : "a productivity profile";
      const why =
        { outside: `isn't what ${list} allows`, listed: `is on ${list} that this rule watches` }[String(part)] ??
        `${list} marks unproductive`;
      if (block === "unseen")
        return `used ${what ?? "a browser or VPN"}, where websites can't be seen, so this alert was sent instead`;
      const tried = block === "again" || (block === "done" && !Number(minutes));
      const did = tried
        ? `tried to open ${name}`
        : Number(minutes)
          ? `used ${name} for ${minutes} min`
          : `opened ${name}`;
      const end =
        { done: ", and it was blocked", again: ", and it was blocked", failed: ", and it couldn't be blocked there" }[
          String(block)
        ] ?? "";
      return `${did}, which ${why}${end}`;
    },
    word: () => "had a word on screen that this rule watches for",
    idle: () => `was idle for more than ${minutes} min`,
    late: () =>
      part === "early" ? `finished more than ${minutes} min early` : `started more than ${minutes} min late`,
    hours: () => `used the device between ${from} and ${to}`,
    usb: () => `used ${what ?? "a USB device or printer"}`,
    signin: () => `had ${tries} failed Windows sign-ins in ${minutes} min`,
    priv: () => `went over ${minutes} min of Private time`,
    offline: () => `went silent for ${minutes} min`,
    pattern: () => `seemed not to be the usual person for ${minutes} min`,
    tamper: () =>
      ({
        blocked: "had DayDesk blocked by antivirus or a firewall",
        removal: "had a removal of DayDesk tried",
      })[String(part)] ?? "had DayDesk stopped",
    clip: () => "copied a word or number that this rule watches for",
  };
  return phrases[rule_type as RuleType]?.() ?? "did what this rule watches for";
}

/** The boxes of block 2 when a type is picked (03-screens.md section 8.1). */
export function startOf(type: RuleType, privateLimit: number): Trigger {
  const starts: Record<RuleType, Trigger> = {
    web: { what: "", minutes: 2 },
    profile: { profile: "own", part: "unproductive", minutes: 5 },
    word: { what: "", apps: "" },
    idle: { minutes: 30 },
    late: { minutes: 15 },
    hours: { from: "22:00", to: "06:00" },
    usb: { kinds: [] },
    signin: { tries: 3, minutes: 10 },
    priv: { minutes: privateLimit },
    offline: { minutes: 15 },
    pattern: { minutes: 10 },
    tamper: { kinds: [] },
    clip: { what: "" },
  };
  return starts[type];
}

const isBetween = (number: number | undefined, least: number, most: number) =>
  Number.isInteger(number) && number! >= least && number! <= most;

function triggerProblem(
  type: RuleType,
  { what, profile, part, minutes, from, to, kinds, tries }: Trigger,
  blocks?: boolean,
) {
  if (type === "web" || type === "word") if (!what?.trim()) return "Fill in what triggers it";
  if (type === "web" && blocks) {
    // A word of one or two letters is in the name of nearly every app.
    if (what!.trim().length < 3) return "Type at least 3 letters of an app that is blocked";
    if (/(^|[/.])daydesk\.in(\/|$)|^daydesk/i.test(what!.trim())) return "DayDesk itself can't be blocked";
  }
  if (type === "profile" && !profile) return "Pick a profile";
  if (type === "profile" && part === "listed" && profile === "own")
    return 'Pick which profile: "Everything it lists" would be all that people should use';
  if (type === "clip" && !what?.trim()) return "Type the word or number to watch for";
  if (type === "usb" && !kinds?.length) return "Tick at least one device kind";
  if (type === "tamper" && !kinds?.length) return "Tick at least one thing to watch for";
  if (type === "hours" && !(from && to)) return "Fill in both times";
  if (type === "hours" && from === to) return "The two times must differ";
  if (type === "signin" && !isBetween(tries, 1, 50)) return "The failed sign-ins must be from 1 to 50";
  const [least, most] = [type === "web" || type === "profile" || type === "late" ? 0 : 1, type === "late" ? 240 : 720];
  if ("minutes" in startOf(type, 1) && !isBetween(minutes, least, most))
    return `The minutes must be from ${least} to ${most}`;
}

function validProblem({ valid_mode, valid_until, conditions }: RuleWords) {
  if (valid_mode === "until" && !valid_until) return "Pick the last day";
  if (valid_mode !== "while") return;
  const { shift, off_shift, days, device_use, ownership, app } = conditions;
  if (!Object.values(conditions).some((one) => one !== undefined && one !== false))
    return "Tick at least one condition";
  if (shift && off_shift) return "It can't be during and outside shift hours at the same time";
  if (days && !days.length) return "Pick at least one day";
  if (device_use && !device_use.length) return "Pick at least one device type";
  if (ownership && !ownership.length) return "Pick at least one device ownership";
  if (app !== undefined && !app.trim()) return "Type the app that must be open";
}

/** Why a rule can't be saved yet. `open` is what someone began and didn't finish. */
export function problemsIn(name: string, rule: RuleWords, open: { left: string; waiting: boolean }) {
  const { type, scope, actions } = rule;
  // A whole address that was left in the box counts.
  const typed = actions.email_to ? open.left.trim() : "";
  const left = !isAddress(typed) && typed;
  const problems: [number, string | false | undefined][] = [
    [1, !type && "Pick a type"],
    [2, type && triggerProblem(type, rule.trigger, actions.block)],
    [3, open.waiting && "You ticked something but didn't add it. Add it, or press Cancel there"],
    [3, !open.waiting && !scope.some(({ side }) => side === "include") && "Add who it applies to"],
    [4, validProblem(rule)],
    [5, !Object.keys(actions).length && "Tick at least one action"],
    [5, actions.block && actions.ask && "It can block or ask, not both. Blocked things can be asked for as well"],
    [5, actions.shots !== undefined && !isBetween(actions.shots, 1, 30) && "Screenshots can go on for 1 to 30 minutes"],
    [5, actions.rec !== undefined && !isBetween(actions.rec, 1, 10) && "A recording can take 1 to 10 minutes"],
    [5, actions.push_users?.length === 0 && 'Pick at least one user, or untick "Push notification to chosen users"'],
    [5, left && `"${left}" is not a person or a full email address`],
    [
      5,
      actions.email_to?.length === 0 &&
        !typed &&
        'Add at least one person or email address, or untick "Email to people or addresses you choose"',
    ],
  ];
  return [
    ...(name.trim() ? [] : ["Give the rule a name."]),
    ...problems.flatMap(([block, words]) => (words ? [`${words} (block ${block}).`] : [])),
  ];
}
