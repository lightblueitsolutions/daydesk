import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
  changesOf,
  countsOf,
  draftOf,
  guessKind,
  putOn,
  restOf,
  regroup,
  startFrom,
  whyNot,
  withRest,
  type DraftEntry,
} from "@/modules/profiles/draft";
import { coversOf, csvCells, listRows, readList, textOf } from "@/modules/profiles/file";
import {
  countWords,
  entryWords,
  problemLines,
  profileAddress,
  profileSentence,
  scopeWords,
  verdicts,
  type Entry,
} from "@/modules/profiles/list";
import { templates } from "@/modules/profiles/templates";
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
    expect(await readList(file, productWords)).toEqual({
      rows: [
        { ...blank, row: 2, name: "Tally Prime", group: "Productive" },
        { ...blank, row: 3, name: "youtube.com", group: "Unproductive" },
        { ...blank, row: 5, name: "Paint", group: "great" },
      ],
    });
  });

  it("says what is wrong with a file that can't be used", async () => {
    const problem = async (file: File) => ((await readList(file, productWords)) as { problem: string }).problem;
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
      'Row 17: no profile is filled in for "Paint". Write its name, or Company list if it is for everyone.',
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
});

describe("a profile that is being filled", () => {
  const saved: Entry[] = [
    { kind: "app", name: "Tally", verdict: "productive" },
    { kind: "site", name: "youtube.com", verdict: "unproductive" },
  ];

  it("sends only what differs from what is saved", () => {
    expect(changesOf(saved, saved)).toEqual([]);
    const draft = putOn(
      saved.filter(({ kind }) => kind === "app"),
      [draftOf(null, "TALLY", "neutral"), draftOf(null, "https://www.Netflix.com/in", "unproductive")],
    );
    expect(changesOf(saved, draft)).toEqual([
      { kind: "site", name: "youtube.com", verdict: null },
      { kind: null, name: "netflix.com", verdict: "unproductive" },
      { kind: "app", name: "Tally", verdict: "neutral" },
    ]);
  });

  it("guesses what is a website, and leaves the last word to the database", () => {
    expect(
      ["youtube.com", "https://a.example/b", "WhatsApp.Root", "excel.exe", "Marg ERP", "v2.1"].map(guessKind),
    ).toEqual(["site", "site", "app", "app", "app", "app"]);
    expect(changesOf([], [draftOf("app", "youtube.com", "neutral")])).toEqual([
      { kind: "app", name: "youtube.com", verdict: "neutral" },
    ]);
  });

  it("swaps one template for another, and keeps what was put there by hand", () => {
    const [office, accounts] = templates;
    const own = draftOf(null, "Marg ERP", "unproductive");
    const first = startFrom([own], office!.entries);
    expect(first).toHaveLength(1 + office!.entries.length);
    const second = startFrom(first, accounts!.entries);
    // The template has it too, but the choice of the person stays.
    expect(second.filter(({ name }) => name === "Marg ERP")).toEqual([own]);
    expect(second).toHaveLength(accounts!.entries.length);
    expect(startFrom(second, [])).toEqual([own]);
  });

  it("keeps the group that someone chose for a name of the template", () => {
    const [office, accounts] = templates;
    const [excel, ...others] = startFrom([], office!.entries);
    const draft = [regroup(excel!, "unproductive"), ...others];
    const next = startFrom(draft, accounts!.entries);
    expect(next.filter(({ name }) => name === "Microsoft Excel").map(({ verdict }) => verdict)).toEqual([
      "unproductive",
    ]);
    expect(putOn(draft, [draftOf("app", "Microsoft Excel", "neutral")])[0]).toEqual({
      ...{ kind: "app", name: "Microsoft Excel", verdict: "neutral" },
    });
  });

  it("says at once what can't stand on a list", () => {
    const why = (kind: Entry["kind"] | null, name: string) => whyNot(kind, name, ["Shopping"]);
    for (const [kind, name] of [
      [null, "TallyPrime"],
      [null, `https://shop.example/${"x".repeat(200)}`],
      ["site", "youtube.com"],
      ["category", "shopping"],
      ["word", "erp"],
      ["rest", "*"],
    ] as const)
      expect(why(kind, name), name).toBeUndefined();
    expect(why("site", "TallyPrime")).toMatch(/no address/);
    expect(why("category", "Cooking")).toMatch(/no kind of website/);
    expect(why("word", "ab")).toMatch(/3 letters/);
    expect(why("app", "x".repeat(121))).toMatch(/120 letters/);
  });

  it("adds a template without changing what is there", () => {
    const next = putOn(saved, [draftOf("site", "youtube.com", "productive"), draftOf("app", "Paint", "neutral")], true);
    expect(next.map(({ name, verdict }) => `${name} ${verdict}`)).toEqual([
      "Paint neutral",
      "Tally productive",
      "youtube.com unproductive",
    ]);
  });

  it("can say what everything else is", () => {
    const draft: DraftEntry[] = withRest(saved, "unproductive");
    expect(restOf(draft)).toBe("unproductive");
    expect(countsOf(draft)).toEqual({ productive: 1, neutral: 0, unproductive: 1 });
    expect(withRest(draft, null)).toEqual(saved);
    expect(changesOf(draft, saved)).toEqual([{ kind: "rest", name: "*", verdict: null }]);
  });

  it("is said in one sentence", () => {
    const item = (kind: ScopeItem["kind"], label: string | null, side: ScopeItem["side"] = "include"): ScopeItem => ({
      ...{ side, kind, label, target_id: label, location_ids: null, places: null },
    });
    const scope = [item("area", "Head Office › Billing"), item("device", "DEV-004"), item("person", "Asha", "exclude")];
    expect(scopeWords(scope, productWords)).toBe("Area: Head Office › Billing, Device: DEV-004, except Asha");
    const counts = { productive: 2, neutral: 0, unproductive: 5 };
    expect(countWords(counts, "neutral")).toBe("2 productive, 5 unproductive, everything else neutral");
    expect(profileSentence({ isCompany: false, scope, counts, rest: null, since: "today" }, productWords)).toBe(
      "For Area: Head Office › Billing, Device: DEV-004, except Asha: 2 productive, 5 unproductive, from today on.",
    );
    expect(
      profileSentence({ isCompany: false, scope: [], counts: countsOf([]), rest: null, since: "all" }, productWords),
    ).toBe("For nobody yet: nothing yet, in all reports.");
    expect(entryWords({ kind: "word", entry: "game" })).toBe('names with "game"');
  });
});

describe("the templates", () => {
  it.each(templates.map((template) => [template.name, template] as const))(
    "%s can be put on a list whole",
    (_, one) => {
      const names = one.entries.map(({ kind, name }) => `${kind} ${name.toLowerCase()}`);
      expect(new Set(names).size).toBe(names.length);
      for (const { kind, name } of one.entries)
        // A website stands without "www." and without a page; an app never looks like one.
        if (kind === "site") expect(name).toMatch(/^(?!www\.)[a-z\d-]+(\.[a-z\d-]+)+$/);
        else expect(name.length).toBeLessThanOrEqual(120);
      for (const verdict of verdicts) expect(one.entries.some((entry) => entry.verdict === verdict)).toBe(true);
      expect(one.entries[0]).toEqual({ kind: "app", name: "Microsoft Excel", verdict: "productive" });
    },
  );

  it("differ where the work does", () => {
    const says = (id: string, name: string) =>
      templates.find((one) => one.id === id)!.entries.find((entry) => entry.name === name)?.verdict;
    expect(["office", "accounts", "design"].map((id) => says(id, "youtube.com"))).toEqual([
      "unproductive",
      "unproductive",
      "neutral",
    ]);
    expect(["office", "design", "sales"].map((id) => says(id, "linkedin.com"))).toEqual([
      "neutral",
      "productive",
      "productive",
    ]);
  });
});
