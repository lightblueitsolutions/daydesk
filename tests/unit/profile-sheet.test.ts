import { expect, it, vi } from "vitest";
import { entryFor, type DraftEntry } from "@/modules/profiles/draft";
import { readTabs } from "@/modules/profiles/file";
import type { Entry, ListedProfile, ProfilesPage, UsedRow, WorkPlace } from "@/modules/profiles/list";
import {
  columnHeads,
  jobsOf,
  readFilled,
  sheetLines,
  verdictOf,
  type SheetColumn,
} from "@/modules/profiles/sheet-rows";
import { productWords } from "@/modules/words/words";

vi.mock("server-only", () => ({}));
vi.mock("@/modules/profiles/data", () => ({}));
const { sheetFile } = await import("@/modules/profiles/sheet");

const categories = [
  { name: "Shopping", sites: ["amazon.in"] },
  { name: "Video and music", sites: ["youtube.com"] },
];
const app = (name: string, minutes: number, kind: "app" | "site" = "app"): UsedRow => ({
  ...{ kind, name, minutes, also: [], is_part_of_windows: false, parts: [{ minutes }] },
});
const desk: WorkPlace = {
  ...{ kind: "area", id: "desk", name: "Front Desk", location: "Head Office", devices: 2, people: 0 },
};
const stores: ListedProfile = {
  ...{ id: "p1", name: "Stores", people: 0, devices: 1, rest: null, updated_at: null, by: null, open: 1 },
  scope: [
    {
      ...{ side: "include", kind: "area", target_id: "stores", label: "Head Office › Stores" },
      ...{ location_ids: null, places: null },
    },
  ],
  counts: { productive: 1, neutral: 0, unproductive: 0 },
  minutes: { productive: 1, neutral: 0, unproductive: 0, open: 1 },
};
const page: ProfilesPage = {
  ...{ may_change: true, places: [desk] },
  profiles: [{ ...stores, id: null, name: null, scope: [] }, stores],
};
const entries: Entry[] = [
  { kind: "app", name: "Stock Keeper", verdict: "productive" },
  { kind: "word", name: "game", verdict: "unproductive" },
];
const columns: SheetColumn[] = [
  {
    ...{ key: "area:desk", head: "Front Desk (Head Office)", entries: [] },
    used: {
      ...{ found: 3, kinds: [] },
      rows: [app("Microsoft Excel", 90), app("youtube.com", 60, "site"), app("Booking.com", 5)],
    },
  },
  {
    ...{ key: "p1", head: "Stores (Head Office)", entries },
    used: { found: 2, kinds: [], rows: [app("Microsoft Excel", 200), app("Stock Keeper", 30)] },
  },
];

const sheet = (some: SheetColumn[], key = "all") => ({
  ...{ key, page, categories, choices: [], columns: some, rows: sheetLines(some, categories) },
});
async function opened(made: ReturnType<typeof sheet>) {
  const parts: Uint8Array[] = [];
  for await (const part of sheetFile(made)) parts.push(part);
  const read = await readTabs(new File(parts as BlobPart[], "sheet.xlsx"));
  if ("problem" in read) throw new Error(read.problem);
  return read.tabs;
}
const read = (tabs: Awaited<ReturnType<typeof opened>>, single?: string, of = page) =>
  readFilled(tabs, of, { words: productWords, categories, single });

it("comes filled: what was used, the answers that count, and suggestions only where nothing is answered yet", () => {
  const rows = sheetLines(columns, categories).map(({ name, minutes, answers }) => [name, minutes, ...answers]);
  expect(rows).toEqual([
    // Stores has answers of its own, so nothing is put into its cells that isn't saved.
    ["Microsoft Excel", 290, "productive", null],
    ["youtube.com", 60, "unproductive", null],
    ["Stock Keeper", 30, null, "productive"],
    ["Booking.com", 5, null, null],
    ["Shopping", 0, "unproductive", null],
    ["Video and music", 0, "unproductive", null],
    ["game", 0, null, "unproductive"],
  ]);
  const [excel] = sheetLines(columns.slice(1), categories);
  expect(excel!.what).toBe("Spreadsheets. DayDesk suggests productive");
});

it("answers for what is used only elsewhere, and never against the whole company", () => {
  const some: SheetColumn[] = [
    columns[0]!,
    {
      ...{ key: "p1", head: "Stores", entries: [{ kind: "category", name: "Video and music", verdict: "neutral" }] },
      used: {
        ...{ found: 3, kinds: [] },
        rows: [app("TallyPrime", 9), app("Outlook", 8), app("amazon.in", 7, "site")],
      },
    },
    {
      ...{ key: "company", head: "Whole company", entries: [{ kind: "app", name: "Outlook", verdict: "neutral" }] },
      used: { found: 1, kinds: [], rows: [app("TallyPrime", 12)] },
    },
  ];
  const rows = new Map(sheetLines(some, categories).map(({ name, answers }) => [name, answers]));
  expect(rows.get("TallyPrime")).toEqual(["productive", null, null]);
  // Time at the stores is a part of the whole company's, so it isn't counted twice.
  expect(sheetLines(some, categories).find(({ name }) => name === "TallyPrime")!.minutes).toBe(12);
  expect(rows.get("amazon.in")).toEqual(["unproductive", null, null]);
  expect(rows.get("Outlook")).toEqual([null, null, "neutral"]);
  expect(rows.get("youtube.com")).toEqual(["unproductive", "neutral", null]);
});

it("is read back as it was made, with a new name, and an answer that its kind gives isn't said twice", async () => {
  const tabs = await opened(sheet(columns));
  expect(tabs.map(({ name }) => name)).toEqual(["Side by side", "How to fill it", "Leave this as it is"]);
  tabs[0]!.cells.push(["https://www.portal.example/login", "", "", "Yes", "prodctive"]);
  const { columns: found, unknown } = read(tabs)!;
  expect(unknown).toEqual([]);
  expect(found.map(({ line, unclear }) => [line.key, unclear.map(({ row, name, said }) => [row, name, said])])).toEqual(
    [
      ["area:desk", []],
      ["p1", [[9, "portal.example", "prodctive"]]],
    ],
  );
  expect(jobsOf(found, page, categories)).toEqual([
    {
      which: "new",
      typed: {
        name: "Front Desk",
        scope: [expect.objectContaining({ kind: "area", target_id: "desk", side: "include" })],
        changes: [
          { kind: "app", name: "Microsoft Excel", verdict: "productive" },
          { kind: "category", name: "Shopping", verdict: "unproductive" },
          { kind: "category", name: "Video and music", verdict: "unproductive" },
          { kind: null, name: "portal.example", verdict: "productive" },
        ],
      },
    },
    {
      which: "p1",
      typed: {
        changes: [
          { kind: "app", name: "Stock Keeper", verdict: "productive" },
          { kind: "word", name: "game", verdict: "unproductive" },
        ],
      },
    },
  ]);
});

it("keeps an answer that differs from its kind of website, and an app whose name looks like an address", async () => {
  const tabs = await opened(sheet(columns.slice(0, 1), "area:desk"));
  const cells = tabs[0]!.cells;
  cells.find(([name]) => name === "youtube.com")![3] = "neutral";
  cells.find(([name]) => name === "Booking.com")![3] = "Productive";
  const [job] = jobsOf(read(tabs)!.columns, page, categories);
  expect(job!.typed.changes).toContainEqual({ kind: null, name: "youtube.com", verdict: "neutral" });
  expect(job!.typed.changes).toContainEqual({ kind: "app", name: "Booking.com", verdict: "productive" });
  const draft = job!.typed.changes as DraftEntry[];
  expect(
    entryFor(
      app("youtube.com", 1, "site"),
      draft.map((one) => ({ ...one, kind: one.kind ?? "site" })),
      categories,
    )?.verdict,
  ).toBe("neutral");
});

it("finds the counter again when it got a profile meanwhile, and names a column that is nothing here", async () => {
  const tabs = await opened(sheet(columns));
  tabs[0]!.cells[0]!.push("Mumbai");
  const later: ProfilesPage = {
    ...page,
    profiles: [
      page.profiles[0]!,
      {
        ...stores,
        id: "p2",
        name: "Desk",
        scope: [{ ...stores.scope[0]!, target_id: "desk", label: "Head Office › Front Desk" }],
      },
    ],
  };
  const { columns: found, unknown } = read(tabs, undefined, later)!;
  expect(found.map(({ line }) => line.key)).toEqual(["p2"]);
  expect(unknown).toEqual(["Stores (Head Office)", "Mumbai"]);
});

it("can come back as a CSV file, for what was chosen on the page, and leaves another kind of sheet alone", () => {
  const cells = [
    ["App or website", "What it is", "Used in 30 days", "Is it work here?"],
    ["Marg ERP", "", "", "productive"],
    ["Paint", "", "", ""],
  ];
  expect(read([{ name: "", cells }], "p1")!.columns.map(({ line, answers }) => [line.key, answers.length])).toEqual([
    ["p1", 1],
  ]);
  expect(read([{ name: "", cells }])).toEqual({ columns: [], unknown: ["Is it work here?"] });
  expect(read([{ name: "", cells: [["Profile", "App or website", "Group"]] }])).toBeUndefined();
  expect(read([{ name: "", cells: [["App or website", "Group"]] }])).toBeUndefined();
});

it("understands what people write into a cell", () => {
  expect(["Productive ", "YES", "neutral", "No", "not work", "maybe", ""].map(verdictOf)).toEqual([
    ...["productive", "productive", "neutral", "unproductive", "unproductive", undefined, undefined],
  ]);
});

it("never gives two columns the same head", () => {
  const twice = { ...stores, id: "p3", name: "Second" };
  expect(
    columnHeads(
      [
        { key: "p1", profile: stores },
        { key: "p3", profile: twice },
        { key: "area:desk", place: desk },
      ],
      productWords,
    ),
  ).toEqual(["Stores (Head Office)", "Stores (Head Office) (2)", "Front Desk (Head Office)"]);
});
