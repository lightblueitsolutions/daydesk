import { describe, expect, it, test } from "vitest";
import {
  aboutKinds,
  dateFrom,
  importedWords,
  kinds,
  mostRows,
  problemWords,
  rowsFrom,
} from "../../src/modules/import/kinds";
import { templateFile } from "../../src/modules/import/template";
import { csvCells, readCells } from "../../src/modules/profiles/file";
import { ownWords, productWords } from "../../src/modules/words/words";
import readExcelFile from "read-excel-file/node";

const about = aboutKinds(productWords);
const users = "Name,Username,Email,Role,Location,Area,Teams,Mode";
const read = (csv: string, kind: keyof typeof about = "users", words = about) => rowsFrom(csvCells(csv), words[kind]);

describe("the rows of a spreadsheet", () => {
  it("are found by the heads, in any order, with their own numbers", () => {
    expect(
      read(`\n${users}\nAsha Rao,asha.r,asha@x.example,Employee,Kochi,Sales,,\n\n,,,,,,,\nBiju,,,,,Stores,"A, B",\n`),
    ).toEqual({
      rows: [
        {
          row: 3,
          name: "Asha Rao",
          username: "asha.r",
          email: "asha@x.example",
          role: "Employee",
          location: "Kochi",
          area: "Sales",
        },
        { row: 6, name: "Biju", area: "Stores", teams: "A, B" },
      ],
    });
    expect(read("Group;Notes;Website\nNeutral;x;maps.example", "apps")).toEqual({
      rows: [{ row: 2, name: "maps.example", group: "Neutral" }],
    });
  });

  it("are read with the company's own words in the heads", () => {
    const own = aboutKinds(ownWords([{ word: "area", singular: "Desk", plural: "Desks" }]));
    expect(read("Name,Username,Email,Role,Desk\nAsha,a.r,a@x.example,Employee,Front", "users", own)).toMatchObject({
      rows: [{ area: "Front" }],
    });
  });

  it("aren't taken without a column that is needed, without rows, or when there are too many", () => {
    expect(read("Name,Email,Role,Area\nAsha,a@x.example,Employee,Sales")).toEqual({
      problem: 'This file has no column "Username". Download the template and keep its first row as it is.',
    });
    expect(read(users)).toEqual({ problem: "Only the first row is filled. Add one row for each line below it." });
    expect(read(" \n")).toEqual({ problem: "This file is empty. Download the template and fill it." });
    const many = `App,Group\n${"a,neutral\n".repeat(mostRows + 1)}`;
    expect(read(many, "apps")).toEqual({ problem: "This file has 501 rows. 500 is the most at a time, so split it." });
  });

  it("have dates, hours and mobile numbers as they are kept", () => {
    expect(read("Project code,Title,Assignee,Due,Estimate\nP001,Count,asha,15/1/2027,1.5 h", "tasks")).toEqual({
      rows: [{ row: 2, project: "P001", title: "Count", assignee: "asha", due: "2027-01-15", estimate: "1.5" }],
    });
    expect(read(`${users},Mobile\nAsha,,,,,,,,98450 00000`)).toMatchObject({ rows: [{ mobile: "+919845000000" }] });
  });
});

test.each([
  ["2027-01-15", "2027-01-15"],
  ["15/01/2027", "2027-01-15"],
  ["5-1-27", "2027-01-05"],
  ["15 Jan 2027", "2027-01-15"],
  ["15 January, 2027", "2027-01-15"],
  ["31/02/2027", undefined],
  ["01/15/2027", undefined],
  ["soon", undefined],
])("the date %s is %s", (typed, date) => expect(dateFrom(typed)).toBe(date));

test.each([
  ["duplicate: username", { username: "arun.p" }, "Duplicate username (product-wide)"],
  ["duplicate: email", { email: "a@x.example" }, "Email is already used"],
  ["unknown: location", { location: "Kollam" }, 'Unknown location "Kollam"'],
  ["several: area", { area: "Sales" }, 'More than one area "Sales"'],
  ["invalid: email", { email: "arun" }, "Bad email"],
  ["invalid: email", {}, "No email"],
  ["invalid: role", { role: "Super Admin" }, `Role "Super Admin" can't be given here`],
  ["duplicate: employee_id", { employee_id: "E1" }, "Employee ID is already used"],
  ["seat_needed", {}, "No free Work seat"],
  ["something new", {}, "Can't be imported"],
])("%s with %o says %s", (why, row, words) => expect(problemWords(why, { row: 2, ...row }, about.users)).toBe(words));

it("names the boxes of a device and a task as their columns", () => {
  expect(problemWords("unknown: name", { row: 2, name: "PC-9" }, about.devices)).toBe('Unknown device name "PC-9"');
  expect(problemWords("invalid: use", { row: 2, use: "mine" }, about.devices)).toBe("Bad use");
  expect(problemWords("invalid: use", { row: 2 }, about.devices)).toBe("No use");
  expect(problemWords("invalid: due_on", { row: 2, due: "soon" }, about.tasks)).toBe("Bad due");
  expect(problemWords("invalid: assignee_id", { row: 2, assignee: "asha" }, about.tasks)).toBe(
    '"asha" needs a Work login to get tasks',
  );
  expect(problemWords("unknown: project", { row: 2, project: "P9" }, about.tasks)).toBe('Unknown project code "P9"');
});

it("says what was imported", () => {
  expect(importedWords("users", 88, 12, about.users)).toBe(
    "Imported 88 users. Invitations go out by email. 12 rows skipped. Fix them and upload only those.",
  );
  expect(importedWords("tasks", 1, 0, about.tasks)).toBe("Imported 1 task.");
});

describe("a template", () => {
  it.each(kinds)("of %s has the heads that an import looks for, and explains them", async (kind) => {
    const parts: Uint8Array[] = [];
    for await (const part of templateFile(about[kind])) parts.push(part);
    const file = Buffer.concat(parts);
    const [sheet, help] = await readExcelFile(file);
    const heads = about[kind].columns.map(({ head }) => head);
    expect(sheet!.data).toEqual([heads]);
    expect(help!.data.slice(1).map((row) => row[0])).toEqual(heads);
    const filled = [sheet!.data[0]!.map(String), about[kind].columns.map(({ example }) => example)];
    const { rows } = rowsFrom(filled, about[kind]) as { rows: Record<string, unknown>[] };
    expect(Object.keys(rows[0]!)).toHaveLength(heads.length + 1);
    const again = await readCells(new File([file], "template.xlsx"));
    expect(rowsFrom("cells" in again ? again.cells : [], about[kind])).toHaveProperty("problem");
  });
});
