import { expect, test } from "vitest";
import { pageAfterPage } from "../../src/modules/reports/file";
import { partAfterPart, partsOf, rowsAtOnce, type Part } from "../../src/modules/reports/parts";
import type { Answer } from "../../src/modules/reports/reports";

const year = { from: "2025-12-22", to: "2026-12-21" };
const day = 86_400_000;
const lengthOf = ({ from, to }: Part) => (Date.parse(to) - Date.parse(from)) / day + 1;
async function all<T>(rows: AsyncIterable<T>) {
  const list: T[] = [];
  for await (const row of rows) list.push(row);
  return list;
}

test("a report that isn't long is one part", () => {
  expect(partsOf("worked", { ...year, found: 400 })).toEqual([year]);
  expect(partsOf("worked", { from: "2026-12-21", to: "2026-12-21", found: 900_000 })).toHaveLength(1);
});

test("a long one is in parts of about a page, from the newest day to the oldest, each day once", () => {
  for (const name of ["worked", "timesheets"] as const) {
    const parts = partsOf(name, { ...year, found: 500_000 });
    expect(parts.length, name).toBeGreaterThan(20);
    expect(parts[0]!.to).toBe(year.to);
    expect(parts.at(-1)!.from).toBe(year.from);
    parts.slice(1).forEach((part, n) => expect(Date.parse(parts[n]!.from) - Date.parse(part.to)).toBe(day));
    expect(parts.reduce((sum, part) => sum + lengthOf(part), 0)).toBe(365);
  }
});

test("a week is never cut in two", () => {
  // 1 January is a Thursday, and 18 December a Friday.
  const parts = partsOf("timesheets", { from: "2026-01-01", to: "2026-12-18", found: 500_000 });
  expect(parts.at(-1)!.from).toBe("2026-01-01");
  for (const { from } of parts.slice(0, -1)) expect(new Date(from).getUTCDay()).toBe(1);
});

test("a report with a row for each person or app is never cut by its days", () => {
  for (const name of ["attendance", "apps", "tasktime", "alerts", "completion", "devices"] as const)
    expect(partsOf(name, { ...year, found: 900_000 })).toEqual([year]);
});

test("every row comes once and in order, also when a day has more than a page", async () => {
  const size = rowsAtOnce("worked");
  const days = { from: "2026-12-19", to: "2026-12-21" };
  const rowsOn: Record<string, number> = { "2026-12-21": size * 2, "2026-12-20": 5, "2026-12-19": size + 1 };
  const rows = Object.entries(rowsOn).flatMap(([on, many]) => Array.from({ length: many }, (_, n) => `${on} ${n}`));
  const get = async (page: number, most: number, part: Part = days) =>
    rows
      .filter((row) => row.slice(0, 10) >= part.from && row.slice(0, 10) <= part.to)
      .slice((page - 1) * most, page * most);
  const report = { ...days, found: rows.length, rows: [], one_person: false, chosen: {} } as Answer;
  expect(partsOf("worked", report).length).toBeGreaterThan(1);
  expect(await all(partAfterPart("worked", report, get))).toEqual(rows);
});

test("a list with pages of its own is read a few pages at a time, in order", async () => {
  const rows = Array.from({ length: 503 }, (_, n) => n);
  let busy = 0;
  let most = 0;
  const get = async (page: number) => {
    most = Math.max(most, ++busy);
    await new Promise((done) => setTimeout(done, page % 3));
    busy--;
    return rows.slice((page - 1) * 50, page * 50);
  };
  expect(await all(pageAfterPage(rows.slice(0, 50), rows.length, get))).toEqual(rows);
  expect(most).toBe(5);
  expect(await all(pageAfterPage([], 0, get))).toEqual([]);
});
