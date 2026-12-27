import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
  changesOf,
  entryFor,
  guessKind,
  judge,
  minutesOf,
  namedBy,
  rest,
  restOf,
  saidAs,
  suggestionsFor,
  withAnswer,
} from "@/modules/profiles/draft";
import { coversOf, csvCells, listRows, readList, readTabs, textOf } from "@/modules/profiles/file";
import {
  entryWords,
  freeName,
  linesOf,
  named,
  pickName,
  problemLines,
  profileAddress,
  setUpAddress,
  shareOf,
  type Entry,
  type ListedProfile,
  type UsedRow,
  type UsedThere,
  type WorkPlace,
} from "@/modules/profiles/list";
import { guessedKinds, guessFor, knownNames } from "@/modules/profiles/suggestions";
import type { ScopeItem } from "@/modules/scope/scope";
import { ownWords, productWords } from "@/modules/words/words";

const csv = (text: string, name = "list.csv") => new File([text], name);
const blank = { profile: "", covers: "", kind: "" };

describe("a spreadsheet of apps and websites", () => {
  it("keeps the number that each row has in the file, with or without heads", () => {
    const rows = [
      { ...blank, row: 2, name: "Tally Prime", group: "productive" },
      { ...blank, row: 4, name: "youtube.com", group: "unproductive" },
    ];
    expect(
      listRows(
        [
          ["App or website", "Group"],
          ["Tally Prime", "productive"],
          ["", ""],
          ["youtube.com", "unproductive"],
        ],
        productWords,
      ),
    ).toEqual(rows);
    expect(
      listRows([[], ["Tally Prime", "productive"], [""], [" youtube.com ", "unproductive"]], productWords),
    ).toEqual(rows);
  });

  it("finds its columns by their heads", () => {
    expect(
      listRows(
        [
          ["No.", "Group", "Kind", "Website"],
          ["1", "Neutral", "Site", "canva.com"],
        ],
        productWords,
      ),
    ).toEqual([{ ...blank, row: 2, kind: "site", name: "canva.com", group: "Neutral" }]);
  });

  it("can hold several profiles, whom they are for, and every kind of entry", () => {
    const heads = ["Profile", "Applies to", "Kind", "App or website", "Group"];
    const read = (...cells: string[]) => listRows([heads, cells], productWords)![0];
    // The page calls the company's own list "Whole company" now, and the database still knows it by its first name.
    expect(read("Whole company", "", "App", "TallyPrime", "Productive")).toMatchObject({ profile: "Company list" });
    expect(read("Billing", "Whole company", "App", "TallyPrime", "Productive")).toEqual({
      ...{ row: 2, profile: "Billing", covers: "Whole company" },
      ...{ kind: "app", name: "TallyPrime", group: "Productive" },
    });
    expect(read("", "", "Kind of website", "Shopping", "Unproductive")).toMatchObject({ kind: "category" });
    expect(read("", "", "name contains", "game", "Unproductive")).toMatchObject({ kind: "word", name: "game" });
    expect(read("", "", "Everything else", "", "Unproductive")).toMatchObject({ kind: "rest", name: "*" });
    // A word that means nothing goes on as it is, so that the answer can name it.
    expect(read("", "", "Gadget", "x", "Neutral")).toMatchObject({ kind: "Gadget" });
  });

  it("finds its columns under a title, and by other words for the same", () => {
    const read = (...cells: string[][]) => listRows(cells, productWords);
    const entry = { kind: "", name: "TallyPrime", group: "Productive" };
    // "Productivity profile" is not the group, although it starts like it.
    expect(
      read(
        ["Our apps, December"],
        [],
        ["Productivity profile", "Application(s)", "Productivity"],
        ["Billing", "TallyPrime", "Productive"],
      ),
    ).toEqual([{ ...entry, row: 4, profile: "Billing", covers: "" }]);
    for (const head of ["Apps and websites", "Applications", "Programs", "Website"])
      expect(read([head, "Group"], ["TallyPrime", "Productive"]), head).toEqual([{ ...entry, ...blank, row: 2 }]);
    // Nothing says what is what. Better to say so than to name every row.
    expect(read(["Dept", "What", "Verdict"], ["Billing", "TallyPrime", "Productive"])).toBeUndefined();
    expect(read([], [""])).toEqual([]);
  });

  it("is read in each of the ways in which Excel saves a CSV file", () => {
    const text = "Café Manager,neutral";
    const bytes = (...all: number[]) => new Uint8Array(all).buffer;
    const letters = [...text].map((letter) => letter.charCodeAt(0));
    expect(textOf(new TextEncoder().encode(text).buffer)).toBe(text);
    expect(textOf(bytes(...letters))).toBe(text);
    expect(textOf(bytes(0xff, 0xfe, ...letters.flatMap((code) => [code, 0])))).toBe(text);
    expect(textOf(bytes(0xfe, 0xff, ...letters.flatMap((code) => [0, code])))).toBe(text);
    // Excel's own line about what stands between the cells. The rows keep their numbers.
    expect(csvCells("sep=;\r\nApp;Group\r\nTally, new;neutral")).toEqual([
      [""],
      ["App", "Group"],
      ["Tally, new", "neutral"],
    ]);
  });

  it("says whom a profile is for in the customer's own words", () => {
    const words = ownWords([{ word: "area", singular: "Department", plural: "Departments" }]);
    expect(coversOf("Department: Billing; DEV-004\nEmployee: Asha Rao", words)).toBe(
      "area: Billing; DEV-004; person: Asha Rao",
    );
    expect(coversOf("Team: Sales; PC: DEV-001", words)).toBe("team: Sales; device: DEV-001");
    expect(coversOf(" ; ", words)).toBe("");
  });

  it("keeps a row without a group or a name, so that the import can name it", () => {
    expect(listRows([["Notepad"], ["", "neutral"]], productWords)).toEqual([
      { ...blank, row: 1, name: "Notepad", group: "" },
      { ...blank, row: 2, name: "", group: "neutral" },
    ]);
  });

  it("can be a CSV file with commas or semicolons, quotes, and the marks that Excel adds", () => {
    expect(csvCells('\uFEFFapp,group\r\n"Acme, the ""best""",neutral\r\n')).toEqual([
      ["app", "group"],
      ['Acme, the "best"', "neutral"],
      [""],
    ]);
    expect(csvCells("app;group\nTally;neutral")).toEqual([
      ["app", "group"],
      ["Tally", "neutral"],
    ]);
  });

  it("can be an Excel file", async () => {
    const file = new File([await readFile("tests/files/productivity-list.xlsx")], "List.XLSX");
    const { tabs } = (await readTabs(file)) as Extract<Awaited<ReturnType<typeof readTabs>>, { tabs: unknown }>;
    expect(readList(tabs[0]!.cells, productWords)).toEqual({
      rows: [
        { ...blank, row: 2, name: "Tally Prime", group: "Productive" },
        { ...blank, row: 3, name: "youtube.com", group: "Unproductive" },
        { ...blank, row: 5, name: "Paint", group: "great" },
      ],
    });
  });

  it("says what is wrong with a file that can't be used", async () => {
    const problem = async (file: File) => {
      const read = await readTabs(file);
      return ((("problem" in read && read) || readList(read.tabs[0]!.cells, productWords)) as { problem: string })
        .problem;
    };
    expect(await problem(csv(""))).toBe("Choose a spreadsheet.");
    expect(await problem(csv("a,b", "list.pdf"))).toBe("Choose an .xlsx or .csv file.");
    expect(await problem(csv("not a spreadsheet", "list.xlsx"))).toMatch(/can't be read/);
    expect(await problem(csv("app,group\n"))).toMatch(/^Nothing found/);
    expect(await problem(csv("Tally,neutral\n".repeat(5001)))).toMatch(/5,000/);
    expect(await problem(csv("x".repeat(2_000_001)))).toMatch(/2 MB/);
  });
});

it("an upload names each row that failed and why, in the customer's own words", () => {
  const words = ownWords([{ word: "area", singular: "Department", plural: "Departments" }]);
  expect(
    problemLines(
      [
        { row: 14, why: "group", what: "productve" },
        { row: 15, why: "covers", what: "area: Bilings" },
        { row: 16, why: "name", what: "" },
        { row: 17, why: "profile_blank", what: "Paint" },
        { row: 18, why: "covers_people", what: "person: Asha Rao" },
      ],
      words,
    ),
  ).toEqual({
    rows: [
      'Row 14: the group is "productve". Write Productive, Neutral or Unproductive.',
      "Row 16: no app or website is filled in.",
      'Row 17: no profile is filled in for "Paint". Write its name, or Whole company if it is for everyone.',
    ],
    // What is in these rows is saved, so they stand apart.
    covers: [
      'Row 15: nothing here is called "Department: Bilings".',
      'Row 18: "Person: Asha Rao" is the name of more than one person. Write the User ID instead.',
    ],
  });
  const many = Array.from({ length: 5000 }, (_, n) => ({ row: n + 2, why: "group" as const, what: "" }));
  expect(problemLines(many, words).rows).toHaveLength(201);
  expect(problemLines(many, words).rows.at(-1)).toBe("And 4800 more.");
});

it("a list has an address of its own", () => {
  expect([profileAddress(null), profileAddress("t1")]).toEqual(["/profile-company", "/profile-t1"]);
  expect(setUpAddress({ kind: "area", id: "a1" })).toBe("/profile-new?for=area:a1");
});

const categories = [
  { name: "Social media", sites: ["facebook.com"] },
  { name: "Video and music", sites: ["youtube.com"] },
  { name: "Job sites", sites: ["naukri.com"] },
];
const used = (name: string, minutes: number, more: Partial<UsedRow> = {}): UsedRow => ({
  ...{ kind: guessKind(name), name, minutes, also: [], is_part_of_windows: false, parts: [{ minutes }] },
  ...more,
});
const there = (rows: UsedRow[], kinds: UsedThere["kinds"] = []): UsedThere => ({ found: rows.length, rows, kinds });
const entry = (kind: Entry["kind"], name: string, verdict: Entry["verdict"]): Entry => ({ kind, name, verdict });
const nobody = new Set<string>();

describe("the answers of a profile", () => {
  const saved = [entry("app", "Tally", "productive"), entry("site", "youtube.com", "unproductive")];

  it("are sent only where they differ from what is saved", () => {
    expect(changesOf(saved, saved)).toEqual([]);
    const draft = withAnswer(
      withAnswer(withAnswer(saved, { kind: "app", name: "TALLY" }, "neutral"), saved[1]!, null),
      namedBy("https://www.Netflix.com/in"),
      "unproductive",
    );
    expect(changesOf(saved, draft)).toEqual([
      { kind: "site", name: "youtube.com", verdict: null },
      { kind: "app", name: "TALLY", verdict: "neutral" },
      { kind: null, name: "netflix.com", verdict: "unproductive" },
    ]);
  });

  it("guess what is a website, and leave the last word to the database", () => {
    expect(
      ["youtube.com", "https://a.example/b", "WhatsApp.Root", "excel.exe", "Marg ERP", "v2.1"].map(guessKind),
    ).toEqual(["site", "site", "app", "app", "app", "app"]);
  });

  it("decide about what was used in the order of the database", () => {
    const of = (name: string, entries: Entry[], more: Partial<UsedRow> = {}) =>
      entryFor(used(name, 1, more), entries, categories)?.name;
    // An app goes by any of its names. Its own goes first.
    expect(of("WhatsApp.Root", [entry("app", "WhatsApp", "neutral")])).toBe("WhatsApp");
    expect(of("EXCEL.EXE", [entry("app", "Microsoft Excel", "neutral")], { also: ["microsoft excel"] })).toBe(
      "Microsoft Excel",
    );
    expect(
      of("Tally", [entry("app", "TallyPrime", "neutral"), entry("app", "tally", "neutral")], { also: ["tallyprime"] }),
    ).toBe("tally");
    // A website goes by the longest address, then by its kind, then by a part of its name.
    const all = [
      entry("word", "tube", "neutral"),
      entry("category", "Video and music", "unproductive"),
      entry("site", "youtube.com", "neutral"),
      entry("site", "music.youtube.com", "productive"),
    ];
    expect(of("a.music.youtube.com", all)).toBe("music.youtube.com");
    expect(of("m.youtube.com", all)).toBe("youtube.com");
    expect(of("m.youtube.com", all.slice(0, 2))).toBe("Video and music");
    expect(of("m.youtube.com", all.slice(0, 1))).toBe("tube");
    expect(of("notyoutube.com", all.slice(1))).toBeUndefined();
    expect(of("Chess game", [entry("word", "ess", "neutral"), entry("word", "game", "neutral")])).toBe("game");
  });

  it("count where no closer profile goes first, and a wider one where they say nothing", () => {
    const row = used("Canva", 100, {
      parts: [
        { minutes: 60, wider: "productive", wider_by: "Sales" },
        { minutes: 30, closer: "neutral", closer_by: "Asha" },
        { minutes: 10 },
      ],
    });
    expect(judge(row, [], categories)).toEqual({ verdict: null, because: null });
    expect(minutesOf([row], [], categories)).toEqual({ productive: 60, neutral: 30, unproductive: 0, open: 10 });
    const own = [entry("app", "Canva", "unproductive")];
    expect(judge(row, own, categories)).toMatchObject({ verdict: "unproductive", because: "entry" });
    expect(minutesOf([row], own, categories)).toEqual({ productive: 0, neutral: 30, unproductive: 70, open: 0 });
    expect(judge(row, [{ ...rest, verdict: "neutral" }], categories)).toEqual({ verdict: "neutral", because: "rest" });
    expect(judge({ ...row, parts: row.parts.slice(0, 2) }, [], categories)).toMatchObject({
      ...{ verdict: "productive", because: "wider", by: "Sales" },
    });
    expect(judge({ ...row, parts: row.parts.slice(1, 2) }, [], categories)).toMatchObject({
      ...{ verdict: "neutral", because: "closer", by: "Asha" },
    });
  });

  it("can say what everything else is", () => {
    const draft = withAnswer(saved, rest, "unproductive");
    expect(restOf(draft)).toBe("unproductive");
    expect(changesOf(draft, withAnswer(draft, rest, null))).toEqual([{ kind: "rest", name: "*", verdict: null }]);
    expect(
      saidAs(
        [...draft, entry("category", "Social media", "unproductive"), entry("word", "game", "unproductive")],
        "unproductive",
      ),
    ).toEqual(["youtube.com", "social media", 'names with "game"']);
  });

  it("is said in few words", () => {
    expect(entryWords({ kind: "word", entry: "game" })).toBe('names with "game"');
    expect([named([]), named(["A"]), named(["A", "B", "C"]), named(["A", "B", "C", "D"], 2)]).toEqual([
      "",
      "A",
      "A, B and C",
      "A, B and 2 more",
    ]);
    const item = (kind: ScopeItem["kind"], label: string | null): ScopeItem => ({
      ...{ side: "include", kind, label, target_id: label, location_ids: null, places: null },
    });
    const own = ownWords([{ word: "area", singular: "Counter", plural: "Counters" }]);
    expect(
      [item("area", "Head Office › Billing"), item("device", "DEV-004"), item("person", null), item("all", null)].map(
        (one) => pickName(one, own),
      ),
    ).toEqual(["Billing (Head Office)", "DEV-004", "One person you can't see", "Whole company"]);
    expect(freeName(["Billing", "Billing", "Sales"], ["billing and sales"])).toBe("Billing and Sales 2");
    expect(freeName(["x".repeat(80)], []).length).toBeLessThanOrEqual(60);
  });
});

describe("what DayDesk suggests", () => {
  const rows = [
    used("Microsoft Excel", 50),
    used("m.youtube.com", 40),
    used("WhatsApp.Root", 30),
    used("portal.example", 20),
    used("Runtime Broker", 10, { is_part_of_windows: true }),
  ];
  const suggested = (what: UsedThere, entries: Entry[] = [], refused: ReadonlySet<string> = nobody) =>
    suggestionsFor(what, { entries, refused, categories }).map(({ name, verdict }) => `${name} ${verdict}`);

  it("is only what it knows, whole kinds of website first", () => {
    expect(suggested(there(rows))).toEqual([
      "Social media unproductive",
      "Video and music unproductive",
      "Microsoft Excel productive",
      "Runtime Broker neutral",
    ]);
  });

  it("never stands in the way of an answer, of one that was taken off, or of a wider profile", () => {
    expect(
      suggested(there(rows), [
        entry("category", "Social media", "neutral"),
        entry("site", "youtube.com", "productive"),
      ]),
    ).toEqual(["Video and music unproductive", "Microsoft Excel productive", "Runtime Broker neutral"]);
    expect(suggested(there(rows), [], new Set(["app microsoft excel", "category video and music"]))).toEqual([
      "Social media unproductive",
      "Runtime Broker neutral",
    ]);
    const wider = there(
      [used("Microsoft Excel", 50, { parts: [{ minutes: 50, wider: "neutral" }] })],
      [{ name: "Video and music", verdict: null }],
    );
    expect(suggested(wider)).toEqual(["Social media unproductive"]);
    // What is said about everything else would hide the wider profile, and what DayDesk knows with it.
    expect(suggested(wider, [{ ...rest, verdict: "unproductive" }])).toEqual([
      "Social media unproductive",
      "Microsoft Excel productive",
    ]);
  });

  it("says what something is also where it depends on the work", () => {
    expect(guessFor({ kind: "app", name: "AnyDesk.exe" })).toEqual({ what: "Lets someone else control this computer" });
    expect(guessFor({ kind: "site", name: "retail.onlinesbi.sbi" })).toEqual({
      verdict: "productive",
      what: "Banking",
    });
    expect(guessFor({ kind: "site", name: "play.google.com" })).toEqual({ what: "DayDesk doesn't know this website" });
    expect(guessFor({ kind: "app", name: "Stock Keeper" })).toEqual({ what: "DayDesk doesn't know this app" });
    expect(guessFor({ kind: "app", name: "EXCEL.EXE", also: ["microsoft excel"] }).verdict).toBe("productive");
    expect(new Set(knownNames).size).toBe(knownNames.length);
    for (const name of knownNames) expect(name).toBe(name.toLowerCase());
    expect(guessedKinds["Job sites"]).toBeUndefined();
  });
});

const place = (id: string, more: Partial<WorkPlace> = {}): WorkPlace => ({
  ...{ kind: "area", id, name: id, location: "Head Office", devices: 1, people: 0, has_profile: false },
  ...more,
});
const profile = (id: string | null, more: Partial<ListedProfile> = {}): ListedProfile => ({
  ...{ id, name: id, scope: [], people: 0, devices: 0, counts: { productive: 0, neutral: 0, unproductive: 0 } },
  ...{ rest: null, updated_at: null, by: null, open: 0 },
  minutes: { productive: 0, neutral: 0, unproductive: 0, open: 0 },
  ...more,
});

it("the page has a line for each counter and team without a profile, then what needs an answer, and last the whole company", () => {
  const picked: ScopeItem = {
    ...{ side: "include", kind: "area", target_id: "stores", label: "Head Office › Stores" },
    ...{ location_ids: null, places: null },
  };
  const lines = linesOf({
    places: [
      place("sales", { kind: "team", devices: 0, people: 4 }),
      place("empty", { kind: "team", devices: 0 }),
      place("desk"),
      place("stores"),
      place("office", { has_profile: true }),
    ],
    profiles: [profile(null, { open: 9 }), profile("done"), profile("waits", { open: 2, scope: [picked] })],
  });
  expect(lines.map(({ key }) => key)).toEqual(["area:desk", "team:sales", "waits", "done", "company"]);
  expect(shareOf({ productive: 1, neutral: 0, unproductive: 0, open: 2 }, "open")).toBe(67);
  expect(shareOf({ productive: 0, neutral: 0, unproductive: 0, open: 0 }, "open")).toBe(0);
});
