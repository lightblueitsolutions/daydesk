import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { csvCells, listRows, readList } from "@/modules/profiles/file";
import { listAddress, problemWords } from "@/modules/profiles/list";

const csv = (text: string, name = "list.csv") => new File([text], name);

describe("a spreadsheet of apps and websites", () => {
  it("keeps the number that each row has in the file, with or without heads", () => {
    const rows = [
      { row: 2, name: "Tally Prime", group: "productive" },
      { row: 4, name: "youtube.com", group: "unproductive" },
    ];
    expect(
      listRows([
        ["App or website", "Group"],
        ["Tally Prime", "productive"],
        ["", ""],
        ["youtube.com", "unproductive"],
      ]),
    ).toEqual(rows);
    expect(listRows([[], ["Tally Prime", "productive"], [""], [" youtube.com ", "unproductive"]])).toEqual(rows);
  });

  it("finds its columns by their heads", () => {
    expect(
      listRows([
        ["No.", "Group", "Kind", "Website"],
        ["1", "Neutral", "Site", "canva.com"],
      ]),
    ).toEqual([{ row: 2, name: "canva.com", group: "Neutral" }]);
  });

  it("keeps a row without a group or a name, so that the import can name it", () => {
    expect(listRows([["Notepad"], ["", "neutral"]])).toEqual([
      { row: 1, name: "Notepad", group: "" },
      { row: 2, name: "", group: "neutral" },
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
    expect(await readList(file)).toEqual({
      rows: [
        { row: 2, name: "Tally Prime", group: "Productive" },
        { row: 3, name: "youtube.com", group: "Unproductive" },
        { row: 5, name: "Paint", group: "great" },
      ],
    });
  });

  it("says what is wrong with a file that can't be used", async () => {
    const problem = async (file: File) => ((await readList(file)) as { problem: string }).problem;
    expect(await problem(csv(""))).toBe("Choose a spreadsheet.");
    expect(await problem(csv("a,b", "list.pdf"))).toBe("Choose an .xlsx or .csv file.");
    expect(await problem(csv("not a spreadsheet", "list.xlsx"))).toMatch(/can't be read/);
    expect(await problem(csv("app,group\n"))).toMatch(/^Nothing found/);
    expect(await problem(csv("Tally,neutral\n".repeat(5001)))).toMatch(/5,000/);
    expect(await problem(csv("x".repeat(2_000_001)))).toMatch(/2 MB/);
  });
});

it("an import names the rows that failed, five at most", () => {
  expect(problemWords([{ row: 14, why: "group" }])).toBe("Import failed on row 14: unknown group.");
  const many = Array.from({ length: 7 }, (_, n) => ({ row: n + 2, why: n ? ("group" as const) : ("name" as const) }));
  expect(problemWords(many)).toBe(
    "Import failed on row 2: no app or website, row 3: unknown group, row 4: unknown group, row 5: unknown group, row 6: unknown group, and 2 more.",
  );
});

it("a list has an address of its own", () => {
  expect([listAddress(), listAddress("t1"), listAddress("t1", 2)]).toEqual([
    "/mon-profiles",
    "/mon-profiles?team=t1",
    "/mon-profiles?team=t1&page=2",
  ]);
});
