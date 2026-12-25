import type { Tools } from "@/modules/profiles/list-page";
import type { AskedApp, Entry, ListedProfile, ProfilePage, ProfilesPage } from "@/modules/profiles/list";
import { templates } from "@/modules/profiles/templates";
import type { ScopeChoices } from "@/modules/scope/picker";
import type { ScopeItem } from "@/modules/scope/scope";

const item = (
  kind: ScopeItem["kind"],
  label: string | null = null,
  side: ScopeItem["side"] = "include",
): ScopeItem => ({ side, kind, label, target_id: label, location_ids: null, places: null });
const list = (
  id: string | null,
  name: string | null,
  rest: Partial<ListedProfile> & Pick<ListedProfile, "counts">,
): ListedProfile => ({
  ...{ id, name, scope: [], people: 0, devices: 0, rest: null },
  ...{ updated_at: "2026-12-19T11:20:00+05:30", by: "Divya Nair" },
  ...rest,
});

export const demoProfiles: ProfilesPage = {
  may_change: true,
  profiles: [
    list(null, null, { people: 28, devices: 4, counts: { productive: 9, neutral: 4, unproductive: 6 } }),
    list("billing", "Billing desk", {
      scope: [item("area", "Head Office › Front Desk"), item("device", "DEV-004")],
      ...{ people: 3, devices: 2, rest: "unproductive" },
      counts: { productive: 18, neutral: 3, unproductive: 31 },
    }),
    list("creative", "Creative", {
      scope: [item("team", "Creative")],
      people: 5,
      counts: { productive: 12, neutral: 1, unproductive: 0 },
    }),
    list("editors", "Video editors", {
      scope: [item("person", "Rahul Varma"), item("person", "Fathima Noor")],
      people: 2,
      counts: { productive: 2, neutral: 0, unproductive: 0 },
    }),
  ],
  figures: { profiles: 3, entries: 86, unlisted: 4, shared_devices: 4, shared_covered: 1 },
};
const demoPeople: ScopeChoices["people"] = [
  { id: "rahul", name: "Rahul Varma", user_number: "40128338", location: "Head Office", area: "Design" },
  { id: "fathima", name: "Fathima Noor", user_number: "40128345", location: "Kochi Port", area: "Front Desk" },
];
export const demoTools: Tools = {
  ...{ find: "", page: 1 },
  unlisted: {
    found: 4,
    rows: [
      { kind: "site", name: "canva.com", minutes: 412, people: 3, devices: 0 },
      { kind: "app", name: "Snipping Tool", minutes: 126, people: 6, devices: 1 },
      { kind: "site", name: "hotstar.com", minutes: 74, people: 0, devices: 2 },
      { kind: "app", name: "Photos", minutes: 18, people: 2, devices: 0 },
    ],
  },
  people: demoPeople,
  devices: [{ id: "4", number: "DEV-004", more: "Shared · Head Office › Front Desk" }],
};
const askedFor = (
  more: Partial<AskedApp> & Pick<AskedApp, "id" | "kind" | "name" | "device" | "asked_at">,
): AskedApp => ({
  ...{ state: "waiting", times: 1, decided_at: null, decided_by: null, takes_off: false },
  lists: [
    { id: "billing", name: "Billing desk" },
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
/** Seen by someone who may change nothing. */
export const readProfiles: ProfilesPage = {
  ...demoProfiles,
  may_change: false,
  figures: { profiles: 3, entries: 86, shared_devices: 4, shared_covered: 4 },
};
/** Nothing yet: only the company's list, which nobody has filled. */
export const noProfiles: ProfilesPage = {
  may_change: true,
  profiles: [
    list(null, null, {
      ...{ people: 0, devices: 0, updated_at: null, by: null },
      counts: { productive: 0, neutral: 0, unproductive: 0 },
    }),
  ],
  figures: { profiles: 0, entries: 0, unlisted: 0, shared_devices: 0, shared_covered: 0 },
};
export const noTools: Tools = { ...demoTools, unlisted: { found: 0, rows: [] }, people: [], devices: [] };
/** Long words, asked many times, and one that comes off a list of things to keep away from. */
export const oddRequests = (): AskedApp[] => [
  askedFor({
    ...{ id: "1", kind: "site", name: `${long}.example`, note: `${long} ${long}`, who: long, device: "DEV-011" },
    ...{ asked_at: "2026-12-22T11:20:00+05:30", times: 12, takes_off: true },
  }),
];
const long = "Averyveryverylongnamethatneverbreaksinanyplacewhereitcouldbe";
/** Long words, many picks, and one that the reader doesn't see. */
export const oddProfiles: ProfilesPage = {
  ...demoProfiles,
  profiles: [
    demoProfiles.profiles[0]!,
    list("long", long, {
      scope: [
        ...Array.from({ length: 12 }, (_, n) => item("device", `DEV-0${n + 10}`)),
        item("person", null, "exclude"),
      ],
      ...{ people: 1, devices: 12 },
      counts: { productive: 0, neutral: 0, unproductive: 0 },
    }),
  ],
};
export const oddTools: Tools = {
  ...demoTools,
  find: "very",
  page: 2,
  unlisted: { found: 61, rows: [{ kind: "site", name: `${long}.example`, minutes: 61, people: 1, devices: 0 }] },
};

const entries: Entry[] = [
  { kind: "app", name: "TallyPrime", verdict: "productive" },
  { kind: "app", name: "Marg ERP", verdict: "productive" },
  { kind: "site", name: "gst.gov.in", verdict: "productive" },
  { kind: "app", name: "Google Chrome", verdict: "neutral" },
  { kind: "category", name: "Social media", verdict: "unproductive" },
  { kind: "word", name: "game", verdict: "unproductive" },
  { kind: "site", name: "youtube.com", verdict: "unproductive" },
  { kind: "rest", name: "*", verdict: "unproductive" },
];
const blank: ProfilePage = {
  may_change: true,
  categories: [
    { name: "Shopping", sites: ["amazon.in"] },
    { name: "Social media", sites: ["facebook.com"] },
    { name: "Video and music", sites: ["youtube.com"] },
  ],
  devices: [],
  rules: [],
  profile: null,
};
const opened = (one: ListedProfile, entries: Entry[], more: Partial<ProfilePage> = {}): ProfilePage => ({
  ...blank,
  profile: { ...one, entries: entries.map((entry) => ({ ...entry, from_day: null })) },
  ...more,
});
export const newDemoProfile = blank;
export const demoProfile = opened(demoProfiles.profiles[1]!, entries, {
  rules: [
    { number: "RL-06", name: "YouTube at the billing desk", state: "active" },
    { number: "RL-07", name: "Outside the profile at night", state: "off" },
  ],
});
export const companyProfile = opened(demoProfiles.profiles[0]!, entries.slice(0, 7));
export const readProfile = opened(demoProfiles.profiles[1]!, entries, { may_change: false, devices: null });
export const oddProfile = opened(oddProfiles.profiles[1]!, [
  { kind: "site", name: `${long}.example`, verdict: "unproductive" },
  ...templates.flatMap((template, n) =>
    template.entries.slice(0, 20).map((entry) => ({ ...entry, name: `${n}${entry.name}` })),
  ),
]);
export const demoProfileChoices: ScopeChoices = {
  places: [
    {
      ...{ id: "head", name: "Head Office", city: "Kochi" },
      areas: [
        { id: "front", name: "Front Desk", devices: 2, people: 3 },
        { id: "design", name: "Design", devices: 1, people: 4 },
      ],
    },
  ],
  teams: [{ id: "creative", name: "Creative", locations: ["Head Office"] }],
  people: demoPeople,
  devices: demoTools.devices,
};
export const demoOthers = demoProfiles.profiles.map(({ id, name }) => ({ id, name }));
