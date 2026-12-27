import { count } from "@/lib/formats";
import type { ScopeItem } from "@/modules/scope/scope";
import { itemWords } from "@/modules/scope/scope";
import type { Words } from "@/modules/words/words";
import type { IconName } from "@/ui/icon";

/** What is work, and what isn't. There can be any number of profiles, each with its answers and whom it is for. The one for the
 * whole company, called the company list in the code, counts wherever no closer one has an answer. */
export const verdicts = ["productive", "neutral", "unproductive"] as const;
export type Verdict = (typeof verdicts)[number];
export const verdictWords: Record<Verdict, string> = {
  productive: "Productive",
  neutral: "Neutral",
  unproductive: "Unproductive",
};

/** What can have a profile of its own: an area with shared devices, or a team. */
export type WorkPlace = {
  kind: "area" | "team";
  id: string;
  name: string;
  location: string | null;
  devices: number;
  people: number;
  /** All of its devices or people follow a profile. */
  has_profile?: boolean;
};

export const profilesPage = "/mon-profiles";
export const newProfile = "/profile-new";
/** A counter or a team without a profile begins with what is used there. */
export const setUpAddress = ({ kind, id }: Pick<WorkPlace, "kind" | "id">) => `${newProfile}?for=${kind}:${id}`;
export const sheetPage = "/profile-sheet";
export const sheetAddress = (which: string) => `${sheetPage}?for=${which}`;
/** Without an ID it is the company's own list. */
export const profileAddress = (id: string | null) => `/profile-${id ?? "company"}`;
export const listName = (name: string | null) => name ?? "Whole company";

/** What can stand on a list. `rest` is everything that the list doesn't name. */
export type EntryKind = "app" | "site" | "category" | "word" | "rest";
export const aboutKinds: Record<EntryKind, [string, IconName]> = {
  app: ["App", "window"],
  site: ["Website", "globe"],
  category: ["Kind of website", "layers"],
  word: ["Name contains", "search"],
  rest: ["Everything else", "more"],
};
export type Entry = { kind: EntryKind; name: string; verdict: Verdict };
/** A change to one entry. Without a verdict it goes. Without a kind the database works out whether it is an app or a website. */
export type EntryChange = { kind: EntryKind | null; name: string; verdict: Verdict | null };

export type Counts = Record<Verdict, number>;
/** Minutes of the last 30 days, judged with the answers of now. `open`: nobody has decided about them. */
export type Minutes = Record<Verdict | "open", number>;
export type ListedProfile = {
  /** Nothing for the company's own list, which is always the first. */
  id: string | null;
  name: string | null;
  scope: ScopeItem[];
  people: number;
  devices: number;
  counts: Counts;
  rest: Verdict | null;
  updated_at: string | null;
  by: string | null;
  minutes: Minutes;
  /** How many apps and websites without an answer were used there. */
  open: number;
};
export type ProfilesPage = {
  may_change: boolean;
  profiles: ListedProfile[];
  places: WorkPlace[];
};

/** Something that was used in the last 30 days where a profile counts. Its minutes fall into parts, because not everyone there has
 * the same other profiles: a `closer` one goes before this profile, and a `wider` one counts where it says nothing. */
export type UsedRow = {
  kind: "app" | "site";
  name: string;
  minutes: number;
  /** Other names of the same app. */
  also: string[];
  is_part_of_windows: boolean;
  /** The longest first. */
  parts: {
    minutes: number;
    closer?: Verdict;
    closer_by?: string;
    wider?: Verdict;
    wider_by?: string;
    by_company?: true;
  }[];
};
export type UsedThere = {
  found: number;
  /** The longest first, 1,000 at most. */
  rows: UsedRow[];
  /** What wider ones say about a whole kind of website. Without a verdict they only name a website of that kind. */
  kinds: { name: string; verdict: Verdict | null }[];
};
export const namesOnAPage = 50;

export type DeviceChoice = {
  id: string;
  number: string;
  windows_name: string | null;
  device_use: "personal" | "multi_user" | "shared";
  area: string | null;
};
export type Category = { name: string; sites: string[] };
export type OtherProfile = { id: string; name: string; scope: ScopeItem[] };
export type ProfileRule = { number: string; name: string; state: "active" | "off" | "expired" };
export type ProfilePage = {
  may_change: boolean;
  categories: Category[];
  devices: DeviceChoice[] | null;
  /** What to tick, and which profile has it now. Only for someone who may change profiles. */
  places: WorkPlace[] | null;
  others: OtherProfile[] | null;
  /** The rules that watch for it. Nothing for someone who can't see rules. */
  rules?: ProfileRule[];
  /** Nothing for one that is new. */
  profile:
    | (Omit<ListedProfile, "people" | "devices" | "minutes" | "open"> & {
        entries: (Entry & { from_day: string | null })[];
      })
    | null;
};

/** What happens to past reports, and from when a change counts, as the end of a sentence. */
export const sinces = ["today", "month", "last_month", "all"] as const;
export type Since = (typeof sinces)[number];
export const sinceWords: Record<Since, [string, string]> = {
  today: ["Stay as they are. It counts from today (usual)", "from today on"],
  month: ["Work out this month again", "for this whole month"],
  last_month: ["Work out last month and this month again", "from the start of last month on"],
  all: ["Work out all reports again", "in all reports"],
};

/** "Front Desk (Head Office)": a counter goes by its name, with where it is. */
export const placeName = ({ name, location }: Pick<WorkPlace, "name" | "location">) =>
  location ? `${name} (${location})` : name;
export function pickName(item: ScopeItem, words: Words) {
  if (item.label === null || !["area", "team", "location", "device"].includes(item.kind)) return itemWords(item, words);
  const [location, name] = item.label.split(" › ");
  return item.kind === "area" && name ? placeName({ name, location: location! }) : item.label;
}
/** "A, B and C", or "A, B and 7 more". */
export function named(names: string[], most = 12) {
  const shown = names.length > most + 1 ? [...names.slice(0, most), `${names.length - most} more`] : names;
  return shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}` : (shown[0] ?? "");
}
/** A name for a new profile, after whom it is for, that no other one has. */
export function freeName(names: string[], taken: string[]) {
  const base = named([...new Set(names)], 3)
    .slice(0, 56)
    .trim();
  const has = new Set(taken.map((name) => name.toLowerCase()));
  let name = base;
  for (let n = 2; base && has.has(name.toLowerCase()); n++) name = `${base} ${n}`;
  return name;
}
export const picksOn = (scope: ScopeItem[], side: ScopeItem["side"]) => scope.filter((item) => item.side === side);
/** Both have the same thing in them. */
export const isSamePick = (a: ScopeItem, b: ScopeItem) =>
  a.kind === b.kind &&
  a.target_id === b.target_id &&
  [...(a.location_ids ?? [])].sort().join() === [...(b.location_ids ?? [])].sort().join();
export const pickOf = (place: WorkPlace): ScopeItem => ({
  ...{ side: "include", kind: place.kind, target_id: place.id, location_ids: null, places: null },
  label: place.location ? `${place.location} › ${place.name}` : place.name,
});

/** The lines of the page. What needs someone stands first, and the whole company last. */
export type Line = { key: string; place: WorkPlace } | { key: string; profile: ListedProfile };
export function linesOf({ places, profiles }: Pick<ProfilesPage, "places" | "profiles">): Line[] {
  const picked = new Set(profiles.flatMap(({ scope }) => picksOn(scope, "include").map(({ target_id }) => target_id)));
  const needs = (line: Line) => {
    if ("place" in line) return line.place.kind === "area" ? 0 : 1;
    return line.profile.id === null ? 4 : line.profile.open ? 2 : 3;
  };
  return [
    ...places
      .filter(({ id, devices, people, has_profile }) => !has_profile && !picked.has(id) && devices + people > 0)
      .map((place): Line => ({ key: `${place.kind}:${place.id}`, place })),
    ...profiles.map((profile): Line => ({ key: profile.id ?? "company", profile })),
  ].sort((a, b) => needs(a) - needs(b));
}
export const allOf = ({ productive, neutral, unproductive, open }: Minutes) =>
  productive + neutral + unproductive + open;
/** What makes up a share of the time, in whole per cent. */
export const shareOf = (minutes: Minutes, part: keyof Minutes) =>
  Math.round((minutes[part] * 100) / (allOf(minutes) || 1));

/** One of the lists that count for a person or a device, and what it says about an app. */
export type Said = {
  list: string | null;
  level: number;
  verdict: Verdict | null;
  kind: EntryKind | null;
  entry: string | null;
  decides: boolean;
  is_hidden?: true;
};
export type Decided = {
  kind: "app" | "site";
  name: string;
  verdict: Verdict;
  /** The device whose profiles count along. */
  device: string | null;
  /** How many devices the person uses, when none was asked for. One with a profile of its own can differ. */
  of_devices: number;
  chain: Said[];
};
/** Which entry it was: "Tally", "names with game", "kind of website: Shopping". */
export const entryWords = ({ kind, entry }: Pick<Said, "kind" | "entry">) =>
  kind === "rest"
    ? "everything else"
    : kind === "word"
      ? `names with "${entry}"`
      : kind === "category"
        ? `kind of website: ${entry}`
        : (entry ?? "");

/** A row of a spreadsheet, with its number there. */
export type SheetRow = {
  row: number;
  profile: string;
  covers: string;
  kind: string;
  name: string;
  group: string;
};
export const mostRows = 5000;

export type Problem = {
  row: number;
  why:
    | "profile"
    | "profile_blank"
    | "profile_hidden"
    | "kind"
    | "name"
    | "group"
    | "covers"
    | "covers_several"
    | "covers_people"
    | "covers_company";
  what: string;
};
export type Uploaded = {
  saved: number;
  recounted: boolean;
  profiles: { name: string | null; is_new: boolean; saved: number; is_for_nobody: boolean }[];
  problems: Problem[];
};

const quoted = (what: string) => (what ? `"${what.slice(0, 60)}"` : "nothing");
const whyWords: Record<Problem["why"], (what: string) => string> = {
  profile: (what) => `the profile name ${quoted(what)} must have 2 to 60 letters`,
  profile_blank: (what) =>
    `no profile is filled in for ${quoted(what)}. Write its name, or Whole company if it is for everyone`,
  profile_hidden: (what) => `the profile ${quoted(what)} is for people or devices that you don't see`,
  kind: (what) => `${quoted(what)} is no kind. Write App, Website, Kind of website, Name contains or Everything else`,
  name: (what) =>
    what ? `${quoted(what)} is no app, website or kind of website that can be used` : "no app or website is filled in",
  group: (what) => `the group is ${quoted(what)}. Write Productive, Neutral or Unproductive`,
  covers: (what) => `nothing here is called ${quoted(what)}`,
  covers_several: (what) =>
    `${quoted(what)} is the name of more than one thing. Write what it is before it, such as "Device: ..."`,
  covers_people: (what) => `${quoted(what)} is the name of more than one person. Write the User ID instead`,
  covers_company: () => "the one for the whole company is for everyone, so it takes nothing under Applies to",
};
/** The customer's own word for it, as it stood in the sheet. */
const inOwnWords = (what: string, { location, area, team }: Words) =>
  what.replace(/^(location|area|team|device|person):/, (_, word: string) => {
    const own: Record<string, string> = { location: location.One, area: area.One, team: team.One, device: "Device" };
    return `${own[word] ?? "Person"}:`;
  });
const mostLines = 200;
/** One line for each row that couldn't be read. Those about whom a profile is for stand apart: their app or website is saved. */
export function problemLines(problems: Problem[], words: Words) {
  const lines = (some: Problem[]) => {
    const said = some
      .slice(0, mostLines)
      .map(({ row, why, what }) => `Row ${row}: ${whyWords[why](inOwnWords(what ?? "", words))}.`);
    return some.length > said.length ? [...said, `And ${some.length - said.length} more.`] : said;
  };
  const isAboutWhom = ({ why }: Problem) => why.startsWith("covers");
  return { rows: lines(problems.filter((one) => !isAboutWhom(one))), covers: lines(problems.filter(isAboutWhom)) };
}

/** Whether what people see is judged again already. */
export const recalculated = (all: boolean) =>
  all ? "reports are up to date" : "the newest reports are up to date, older ones follow in a few minutes";

export const appsAndSites = (amount: number) => count(amount, "app or website", "apps and websites");

/** Something that a person or a shared device asked for, from the window that a rule shows there. */
export type AskedApp = {
  id: string;
  kind: "app" | "site";
  name: string;
  note?: string;
  /** Nobody on a shared device. */
  who?: string;
  device: string;
  asked_at: string;
  times: number;
  state: "waiting" | "allowed" | "declined";
  decided_at: string | null;
  decided_by: string | null;
  /** The rule watches for what is on a profile, so allowing it takes it off that one. */
  takes_off: boolean;
  /** On which it can be put, the closest first. Nothing for someone who can't answer. */
  lists: { id: string | null; name: string | null }[] | null;
};
