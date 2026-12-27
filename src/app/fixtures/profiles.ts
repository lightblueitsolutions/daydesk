import { judge, minutesOf } from "@/modules/profiles/draft";
import {
  linesOf,
  pickOf,
  type AskedApp,
  type Category,
  type Entry,
  type ListedProfile,
  type ProfilePage,
  type ProfilesPage,
  type UsedRow,
  type UsedThere,
  type Verdict,
  type WorkPlace,
} from "@/modules/profiles/list";
import type { Asking } from "@/modules/profiles/list-page";
import type { FilledSheet } from "@/modules/profiles/sheet";
import { columnHeads, sheetLines } from "@/modules/profiles/sheet-rows";
import type { ScopeChoices } from "@/modules/scope/picker";
import type { ScopeItem, ScopePreview } from "@/modules/scope/scope";
import { productWords } from "@/modules/words/words";

/** The same made-up counters, apps and answers as in prototype/src/profiles.js. */
const area = (id: string, name: string, location: string, devices: number): WorkPlace => ({
  ...{ kind: "area", id, name, location, devices, people: 0 },
});
const team = (id: string, name: string, people: number): WorkPlace => ({
  ...{ kind: "team", id, name, location: null, devices: 0, people },
});
const places = [
  area("fd", "Front Desk", "Head Office", 2),
  area("mf", "Front Desk", "Mumbai Branch", 1),
  area("wd", "Dispatch", "Warehouse", 2),
  area("pd", "Dispatch", "Port Office", 1),
  team("acc", "Accounts", 5),
  team("cre", "Creative", 3),
  team("sal", "Sales", 7),
];
const placed = (id: string) => pickOf(places.find((place) => place.id === id)!);

const categories: Category[] = [
  { name: "Shopping", sites: ["amazon.in", "flipkart.com", "myntra.com", "meesho.com"] },
  { name: "Social media", sites: ["facebook.com", "instagram.com", "x.com", "reddit.com"] },
  { name: "Video and music", sites: ["youtube.com", "netflix.com", "hotstar.com", "spotify.com"] },
  { name: "Games", sites: ["chess.com", "poki.com", "miniclip.com", "roblox.com"] },
  { name: "News and sport", sites: ["ndtv.com", "thehindu.com", "cricbuzz.com", "bbc.com"] },
  { name: "Job sites", sites: ["naukri.com", "indeed.com", "foundit.in", "shine.com"] },
];
const isSite = (name: string) => /\.[a-z]{2,}$/i.test(name);
const answers = (says: Partial<Record<Verdict, string>>): Entry[] =>
  Object.entries(says).flatMap(([verdict, names]) =>
    names.split(", ").map((name): Entry => ({
      kind: categories.some((one) => one.name === name) ? "category" : isSite(name) ? "site" : "app",
      name,
      verdict: verdict as Verdict,
    })),
  );
const wide = answers({ neutral: "chatgpt.com, WhatsApp" });
const used = (minutes: Record<string, number>, isCompany = false): UsedThere => {
  const rows = Object.entries(minutes)
    .toSorted(([, a], [, b]) => b - a)
    .map(([name, time]): UsedRow => {
      const wider = isCompany ? undefined : wide.find((entry) => entry.name === name)?.verdict;
      return {
        ...{ kind: isSite(name) ? "site" : "app", name, minutes: time, also: [], is_part_of_windows: false },
        parts: [{ minutes: time, ...(wider && { wider, by_company: true as const }) }],
      };
    });
  return { found: rows.length, rows, kinds: [] };
};
const front = {
  ...{ "Marg ERP": 3720, "Microsoft Excel": 1480, "File Explorer": 905, WhatsApp: 760, "mail.google.com": 640 },
  ...{ "orders.demoexports.example": 520, "youtube.com": 410, Calculator: 210, "Epson Scan 2": 130 },
  ...{ "facebook.com": 96, "hotstar.com": 74, AnyDesk: 45, "flipkart.com": 22 },
};
const store = {
  ...{ "Marg ERP": 2210, "Microsoft Excel": 1890, "ewaybillgst.gov.in": 980, WhatsApp: 540, "File Explorer": 410 },
  ...{ "youtube.com": 220, "cricbuzz.com": 64 },
};
const office = {
  ...{ TallyPrime: 5200, "Microsoft Excel": 4100, "gst.gov.in": 1300, "mail.google.com": 1240, WhatsApp: 380 },
  ...{ "chatgpt.com": 260, "amazon.in": 58 },
};
/** Everyone together: two front desks, both dispatches, and three teams. */
const all: Record<string, number> = {};
for (const [times, some] of [
  [2, front],
  [1, store],
  [3, office],
] as const)
  for (const [name, minutes] of Object.entries(some)) all[name] = (all[name] ?? 0) + minutes * times;

type Made = { listed: ListedProfile; entries: Entry[]; used: UsedThere };
const made = (
  id: string | null,
  name: string | null,
  found: UsedThere,
  entries: Entry[],
  more: Partial<ListedProfile>,
): Made => ({
  ...{ entries, used: found },
  listed: {
    ...{ id, name, scope: [], people: 0, devices: 0, rest: null },
    ...{ updated_at: "2026-12-19T11:20:00+05:30", by: "Divya Nair" },
    counts: { productive: 0, neutral: 0, unproductive: 0 },
    minutes: minutesOf(found.rows, entries, categories),
    open: found.rows.filter((row) => !judge(row, entries, categories).verdict).length,
    ...more,
  },
});
const company = made(null, null, used(all, true), wide, { people: 28, devices: 6 });
const dispatch = made(
  "dispatch",
  "Dispatch",
  used(store),
  answers({
    productive: "ewaybillgst.gov.in, Marg ERP, Microsoft Excel, WhatsApp",
    unproductive: "Shopping, Social media, Video and music, Games",
  }),
  { scope: [placed("pd"), placed("wd")], devices: 3 },
);
const accounts = made(
  "accounts",
  "Accounts",
  used(office),
  answers({
    productive: "gst.gov.in, mail.google.com, Microsoft Excel, TallyPrime",
    unproductive: "WhatsApp, Shopping",
  }),
  { scope: [placed("acc")], people: 5 },
);

const long = "Averyveryverylongnamethatneverbreaksinanyplacewhereitcouldbe";
const item = (kind: ScopeItem["kind"], label: string | null, side: ScopeItem["side"] = "include"): ScopeItem => ({
  ...{ side, kind, label, target_id: label, location_ids: null, places: null },
});
/** Long words, many picks, one that the reader doesn't see, and more apps than fit on a page. */
const odd = made(
  "long",
  long,
  used({ [long]: 6100, [`${long}.example`]: 4000, ...Object.fromEntries(names(60).map((name, n) => [name, 60 - n])) }),
  [
    { kind: "site", name: `${long}.example`, verdict: "unproductive" },
    { kind: "word", name: long, verdict: "neutral" },
    { kind: "rest", name: "*", verdict: "unproductive" },
  ],
  {
    scope: [...names(12, "DEV-0").map((name) => item("device", name)), item("person", null, "exclude")],
    ...{ people: 1, devices: 12, by: null },
  },
);
function names(many: number, before = "Program ") {
  return Array.from({ length: many }, (_, n) => `${before}${n + 10}`);
}

const pageOf = (all: Made[], more: Partial<ProfilesPage> = {}): ProfilesPage => ({
  ...{ may_change: true, places, profiles: all.map(({ listed }) => listed) },
  ...more,
});
export const demoProfiles = pageOf([company, dispatch, accounts]);
/** Seen by someone who may change nothing. */
export const readProfiles: ProfilesPage = { ...demoProfiles, may_change: false };
/** Nothing yet: only the whole company, about which nobody has said anything, and nothing was used. */
export const noProfiles = pageOf([made(null, null, used({}, true), [], { updated_at: null, by: null })], {
  places: [],
});
export const oddProfiles = pageOf([company, odd], { places: [area("odd", long, long, 1200)] });

const people: ScopeChoices["people"] = [
  { id: "rahul", name: "Rahul Varma", user_number: "40128338", location: "Head Office", area: "Sales" },
  { id: "fathima", name: "Fathima Noor", user_number: "40128345", location: "Port Office", area: "Dispatch" },
];
const devices = [{ id: "4", number: "DEV-004", more: "Shared · Head Office › Front Desk" }];
export const demoAsking: Asking = { people, devices };
export const demoProfileChoices: ScopeChoices = {
  ...{ people, devices },
  places: [
    {
      id: "head",
      name: "Head Office",
      city: "Kochi",
      areas: [{ id: "man", name: "Management", devices: 0, people: 2 }],
    },
  ],
  teams: [],
};

const askedFor = (
  more: Partial<AskedApp> & Pick<AskedApp, "id" | "kind" | "name" | "device" | "asked_at">,
): AskedApp => ({
  ...{ state: "waiting", times: 1, decided_at: null, decided_by: null, takes_off: false },
  lists: [
    { id: "dispatch", name: "Dispatch" },
    { id: null, name: null },
  ],
  ...more,
});
/** One waits, and one was answered. */
export const demoRequests: AskedApp[] = [
  askedFor({
    ...{ id: "1", kind: "app", name: "Canva", note: "For the festival poster" },
    ...{ who: "Karthik Iyer", device: "DEV-011", asked_at: "2026-12-22T11:20:00+05:30" },
  }),
  askedFor({
    ...{ id: "2", kind: "site", name: "hotstar.com", device: "DEV-004", asked_at: "2026-12-22T10:05:00+05:30" },
    ...{ state: "declined", decided_at: "2026-12-22T10:40:00+05:30", decided_by: "Divya Nair", lists: null },
  }),
];
/** Long words, asked many times, and one that comes off a list of things to keep away from. */
export const oddRequests: AskedApp[] = [
  askedFor({
    ...{ id: "1", kind: "site", name: `${long}.example`, note: `${long} ${long}`, who: long, device: "DEV-011" },
    ...{ asked_at: "2026-12-22T11:20:00+05:30", times: 12, takes_off: true },
  }),
];

/** What the page of one profile gets. */
export type DemoProfile = { page: ProfilePage; start?: ScopeItem[]; used?: UsedThere; covers?: ScopePreview };
const blank: ProfilePage = {
  ...{ may_change: true, categories, devices: [], places, rules: [], profile: null },
  others: [dispatch, accounts].map(({ listed }) => ({ id: listed.id!, name: listed.name!, scope: listed.scope })),
};
const covered = (people: number, devices: number): ScopePreview => ({
  people: Array.from({ length: people }, (_, n) => ({
    ...{ id: String(n), name: `Person ${n}`, location: "Head Office", mode: "interactive" as const },
  })),
  devices,
});
const opened = ({ listed, entries, used }: Made, more: Partial<ProfilePage> = {}): DemoProfile => ({
  page: {
    ...blank,
    others: blank.others!.filter(({ id }) => id !== listed.id),
    profile: { ...listed, entries: entries.map((entry) => ({ ...entry, from_day: null })) },
    ...more,
  },
  used,
  ...(listed.id && { covers: covered(listed.people, listed.devices) }),
});
const rules: ProfilePage["rules"] = [
  { number: "RL-06", name: "Not work: dispatch", state: "active" },
  { number: "RL-07", name: "Dispatch at night", state: "off" },
];
export const newDemoProfile: DemoProfile = { page: blank };
export const frontDesk: DemoProfile = {
  ...{ page: blank, start: [placed("fd")], used: used(front), covers: covered(0, 2) },
};
export const demoProfile = opened(dispatch, { rules });
export const companyProfile = opened(company);
export const readProfile = opened(dispatch, {
  ...{ rules, may_change: false, devices: null, places: null, others: null },
});
export const oddProfile = opened(odd);

const heads = columnHeads(linesOf(demoProfiles), productWords);
const filled = new Map([dispatch, accounts, company].map((one) => [one.listed.id ?? "company", one]));
const usedAt: Record<string, UsedThere> = { fd: used(front), mf: used(front), cre: used(office), sal: used(office) };
/** The sheet for one line of the page, or for all of them. */
export function demoProfileSheet(key: string): FilledSheet {
  const choices = linesOf(demoProfiles).map((line, n) => ({ key: line.key, head: heads[n]! }));
  const columns = choices
    .filter((choice) => key === "all" || choice.key === key)
    .map((choice) => {
      const one = filled.get(choice.key);
      return { ...choice, entries: one?.entries ?? [], used: one?.used ?? usedAt[choice.key.split(":")[1]!]! };
    });
  return { ...{ key, page: demoProfiles, categories, choices, columns }, rows: sheetLines(columns, categories) };
}
