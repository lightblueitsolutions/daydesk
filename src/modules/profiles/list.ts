import { count } from "@/lib/formats";
import type { ScopeItem } from "@/modules/scope/scope";
import { itemWords } from "@/modules/scope/scope";
import type { Words } from "@/modules/words/words";
import type { IconName } from "@/ui/icon";

/** Which apps and websites count as productive. The company has a list, and there can be any number of profiles, each with
 * what is in it and whom it is for. */
export const verdicts = ["productive", "neutral", "unproductive"] as const;
export type Verdict = (typeof verdicts)[number];
export const verdictWords: Record<Verdict, string> = {
  productive: "Productive",
  neutral: "Neutral",
  unproductive: "Unproductive",
};

export const profilesPage = "/mon-profiles";
export const newProfile = "/profile-new";
/** Without an ID it is the company's own list. */
export const profileAddress = (id: string | null) => `/profile-${id ?? "company"}`;
export const listName = (name: string | null) => name ?? "Company list";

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
};
export type ProfilesPage = {
  may_change: boolean;
  profiles: ListedProfile[];
  figures: {
    profiles: number;
    entries: number;
    /** Used, but on no list. Only for those who may change lists. */
    unlisted?: number;
    shared_devices: number;
    /** Shared devices that a profile covers. */
    shared_covered: number;
  };
};

/** What was used in the last 30 days and stands on no list. */
export type Unlisted = {
  found: number;
  rows: { kind: "app" | "site"; name: string; minutes: number; people: number; devices: number }[];
};
export const namesOnAPage = 50;

export type DeviceChoice = {
  id: string;
  number: string;
  windows_name: string | null;
  device_use: "personal" | "multi_user" | "shared";
  area: string | null;
};
export type ProfilePage = {
  may_change: boolean;
  categories: { name: string; sites: string[] }[];
  devices: DeviceChoice[] | null;
  /** The rules that name it. Nothing for someone who can't see rules. */
  rules?: { number: string; name: string; state: "active" | "off" | "expired" }[];
  /** Nothing for one that is new. */
  profile: (Omit<ListedProfile, "people" | "devices"> & { entries: (Entry & { from_day: string | null })[] }) | null;
};

/** From when a change counts. */
export const sinces = ["today", "month", "last_month", "all"] as const;
export type Since = (typeof sinces)[number];
export const sinceWords: Record<Since, [string, string]> = {
  today: ["From today on", "Reports of the days before today stay exactly as they are."],
  month: [
    "This month's reports too",
    "Every day of this month is worked out again with this list as it is now. Earlier months stay as they are.",
  ],
  last_month: [
    "Last month's too",
    "Every day of last month and this month is worked out again with this list as it is now. Earlier months stay as they are.",
  ],
  all: [
    "All reports",
    "Every day that DayDesk still has is worked out again with this list as it is now. What was decided about them before is replaced.",
  ],
};

/** Which list decides, from the closest to the person to the furthest. */
export function levelWords({ location, area, team }: Words): Record<number, string> {
  return {
    1: "the person",
    2: "the device",
    3: `their ${team.one}`,
    4: `the ${area.one}`,
    5: `the ${location.one}`,
    6: "the whole company",
    7: "the company list",
  };
}
export const orderWords = ({ location, area, team }: Words) =>
  `the person's own profile, then the device's, the ${team.one}'s, the ${area.one}'s, the ${location.one}'s, one for the whole company, and last the company list`;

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

/** Whom a profile is for, in a few words. */
export function scopeWords(scope: ScopeItem[], words: Words) {
  const said = (side: ScopeItem["side"]) =>
    scope.filter((item) => item.side === side).map((item) => itemWords(item, words));
  const [include, exclude] = [said("include"), said("exclude")];
  if (!include.length) return "Nobody yet";
  return exclude.length ? `${include.join(", ")}, except ${exclude.join(", ")}` : include.join(", ");
}

/** "12 productive, 30 unproductive, everything else neutral". */
export function countWords(counts: Counts, rest: Verdict | null) {
  const parts = verdicts
    .filter((verdict) => counts[verdict])
    .map((verdict) => `${counts[verdict]} ${verdictWords[verdict].toLowerCase()}`);
  if (rest) parts.push(`everything else ${verdictWords[rest].toLowerCase()}`);
  return parts.join(", ") || "Nothing yet";
}

/** The profile as one sentence. */
export function profileSentence(
  profile: { isCompany: boolean; scope: ScopeItem[]; counts: Counts; rest: Verdict | null; since: Since },
  words: Words,
) {
  const { isCompany, scope, counts, rest, since } = profile;
  const whom = isCompany
    ? "everyone and every device, wherever no closer profile says something"
    : scopeWords(scope, words);
  const from = {
    today: "from today on",
    month: "from the 1st of this month on",
    last_month: "from the 1st of last month on",
    all: "in all reports",
  }[since];
  const what = countWords(counts, rest);
  return `For ${whom === "Nobody yet" ? "nobody yet" : whom}: ${what === "Nothing yet" ? "nothing yet" : what}, ${from}.`;
}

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
    `no profile is filled in for ${quoted(what)}. Write its name, or Company list if it is for everyone`,
  profile_hidden: (what) => `the profile ${quoted(what)} is for people or devices that you don't see`,
  kind: (what) => `${quoted(what)} is no kind. Write App, Website, Kind of website, Name contains or Everything else`,
  name: (what) =>
    what ? `${quoted(what)} is no app, website or kind of website that can be used` : "no app or website is filled in",
  group: (what) => `the group is ${quoted(what)}. Write Productive, Neutral or Unproductive`,
  covers: (what) => `nothing here is called ${quoted(what)}`,
  covers_several: (what) =>
    `${quoted(what)} is the name of more than one thing. Write what it is before it, such as "Device: ..."`,
  covers_people: (what) => `${quoted(what)} is the name of more than one person. Write the User ID instead`,
  covers_company: () => "the company list is for everyone, so it takes nothing under Applies to",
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
