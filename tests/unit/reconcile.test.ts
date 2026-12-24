import { expect, test } from "vitest";
import {
  appWords,
  chosenWeek,
  dayInWeek,
  estimateOf,
  minuteWords,
  reportTitle,
  sheetLook,
  sheetsAddress,
  weekOf,
  weeksToChoose,
  weekWords,
  type Sheet,
  type SheetLine,
} from "@/modules/work/reconcile";
import { sheetFileColumns, sheetsColumns } from "@/modules/reports/pages";
import { wordsIn } from "./file-words";

const today = "2026-12-22";

test("an estimate is passed at what the company allows, and not a minute before", () => {
  expect(estimateOf(600, 659, 10)).toMatchObject({ isOver: false, mark: "success", words: "Within, 110%" });
  expect(estimateOf(600, 660, 10)).toMatchObject({ isOver: true, mark: "danger", words: "+10% over" });
  expect(estimateOf(600, 660, 25)).toMatchObject({ isOver: false });
  expect(estimateOf(600, 0, 10)).toMatchObject({ percent: 0, words: "Within, 0%" });
  for (const none of [null, 0]) expect(estimateOf(none, 60, 10)).toBeUndefined();
});

test("a week begins on Monday, and last week is shown until another is chosen", () => {
  for (const day of ["2026-12-21", "2026-12-23", "2026-12-27"]) expect(weekOf(day)).toBe("2026-12-21");
  expect(chosenWeek(undefined, today)).toBe("2026-12-14");
  expect(chosenWeek("2026-12-09", today)).toBe("2026-12-07");
  expect(chosenWeek("2026-12-22", today)).toBe("2026-12-21");
  // The week that begins tomorrow, a day that isn't there, and one from long ago.
  for (const wrong of ["2026-12-28", "2026-02-30", "2024-01-01", "soon", ["2026-12-09"]])
    expect(chosenWeek(wrong, today)).toBe("2026-12-14");
  const weeks = weeksToChoose("2026-12-14", today);
  expect([weeks.length, weeks[0], weeks.at(-1)]).toEqual([13, "2026-09-28", "2026-12-21"]);
  expect(weeksToChoose("2026-08-31", today)[0]).toBe("2026-08-31");
});

test("a week in words", () => {
  expect(weekWords("2026-12-14", today)).toBe("14–20 Dec");
  expect(weekWords("2026-11-30", today)).toBe("30 Nov – 6 Dec");
  expect(weekWords("2026-12-28", today)).toBe("28 Dec – 3 Jan 2027");
  expect(dayInWeek("2026-12-14")).toBe("Mon 14");
  expect(minuteWords(0)).toBe("—");
});

test("an address of the timesheets keeps what is shown, and asks for nothing it doesn't know", () => {
  const who = "0e9b5a4e-9d5c-4a53-8f0a-0b9f4f1c2d3e";
  expect(sheetsAddress({ week: "2026-12-14" })).toBe("/work-timesheets?week=2026-12-14");
  expect(sheetsAddress({ week: "2026-12-14", tab: "approve", page: 2 })).toBe(
    "/work-timesheets?week=2026-12-14&tab=approve&page=2",
  );
  expect(sheetLook({ week: "2026-12-07", tab: "mine", page: "3", who }, today)).toEqual({
    week: "2026-12-07",
    today,
    tab: "mine",
    page: 3,
    who,
  });
  expect(sheetLook({ tab: "all", page: "-1", who: "me" }, today)).toEqual({
    week: "2026-12-14",
    today,
    tab: "approve",
    page: 1,
    who: undefined,
  });
});

const sheet: Sheet = {
  id: "s1",
  week: "2026-12-14",
  who: "Kiran Test",
  state: "draft",
  note: null,
  with_activity: true,
  may_change: true,
  may_decide: false,
  decided_by: null,
  approvers: [],
  days: [
    {
      day: "2026-12-14",
      activity_min: 490,
      task_min: 445,
      added_min: 0,
      confirmed_min: 480,
      note: null,
      is_typed: true,
    },
    {
      day: "2026-12-15",
      activity_min: null,
      task_min: 0,
      added_min: 0,
      confirmed_min: 0,
      note: "Leave",
      is_typed: true,
    },
    { day: "2026-12-16", activity_min: null, task_min: 0, added_min: 0, confirmed_min: 0, note: null, is_typed: false },
  ],
};

test("a timesheet's file has the columns of the page: activity only for those who see their own", () => {
  expect(wordsIn(sheetFileColumns(sheet, "Task"), sheet.days)).toEqual([
    ["Day", "From activity", "Task time", "Confirmed", "Note"],
    ["Mon 14", "8h 10m", "7h 25m", "8h 00m", "—"],
    ["Tue 15", "—", "—", "0m", "Leave"],
    ["Wed 16", "—", "—", "—", "—"],
  ]);
  const byHand = { ...sheet, with_activity: false, days: [{ ...sheet.days[0]!, activity_min: null, added_min: 35 }] };
  expect(wordsIn(sheetFileColumns(byHand, "Job"), byHand.days)).toEqual([
    ["Day", "Job time", "Added by hand", "Confirmed", "Note"],
    ["Mon 14", "7h 25m", "35m", "8h 00m", "—"],
  ]);
});

test("the file of a week has a row for each person", () => {
  const line = { id: null, person_id: "p", who: "Kiran Test", note: null, may_decide: false } as const;
  const lines: SheetLine[] = [
    { ...line, state: "returned", hours: [354, 0, 0, 0, 0, 0, 0], approver: "Mira Test" },
    { ...line, state: "draft", hours: [0, 0, 0, 0, 0, 0, 0], approver: null },
  ];
  const columns = sheetsColumns("2026-12-14");
  const rows = wordsIn(columns, lines);
  expect(rows[0]).toEqual("Person,Mon 14,Tue 15,Wed 16,Thu 17,Fri 18,Sat 19,Sun 20,Total,Status,Approver".split(","));
  expect(rows[1]).toEqual("Kiran Test,5.9,—,—,—,—,—,—,5.9,Rejected,Mira Test".split(","));
  expect(rows[2]!.slice(-3)).toEqual(["0.0", "Draft", "—"]);
  // Excel adds up what was measured, not what was rounded: five days of 8.07 hours are 40.3, not 40.5.
  const long: SheetLine = { ...lines[0]!, hours: [484, 484, 484, 484, 484, 0, 0] };
  const days = [1, 2, 3, 4, 5].map((place) => columns[place]!.cell(long).value!);
  expect(days.reduce((sum, one) => sum + one, 0)).toBeCloseTo(columns[8]!.cell(long).value!);
  expect(columns[8]!.cell(long)).toMatchObject({ words: "40.3", format: "0.0" });
});

test("what is said about apps and reports", () => {
  expect(
    appWords([
      { name: "Microsoft Excel", detail: "Prices.xlsx" },
      { name: "gst.gov.in", detail: null },
    ]),
  ).toBe("Microsoft Excel · Prices.xlsx, gst.gov.in");
  expect(reportTitle({ self: true, day: true })).toBe("Daily self-report and end-of-day report");
  expect(reportTitle({ self: true, day: false })).toBe("Daily self-report");
  expect(reportTitle({ self: false, day: true })).toBe("End-of-day report");
});
