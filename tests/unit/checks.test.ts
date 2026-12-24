import { expect, test } from "vitest";
import { checksAddress, limitWords, shownOf, whyOf, type CheckLine } from "@/modules/work/checks";
import { checkColumns } from "@/modules/reports/pages";
import { wordsIn } from "./file-words";

const line: CheckLine = {
  id: "c1",
  who: "Karthik Iyer",
  code: "P001-TSK-004",
  title: "Prepare invoice",
  from: "2026-12-21T08:35:00Z",
  to: "2026-12-21T10:10:00Z",
  app: "youtube.com",
  minutes: 6,
  tier: "not_allowed",
  state: "open",
  is_work_account: false,
  decided_by: null,
};

test("the address keeps the day, what is shown and the page, and leaves out what is usual", () => {
  expect(checksAddress({ day: "2026-12-21" })).toBe("/work-check?day=2026-12-21");
  expect(checksAddress({ day: "2026-12-21", show: "open", page: 1 })).toBe("/work-check?day=2026-12-21");
  expect(checksAddress({ day: "2026-12-21", show: "fine", page: 2 })).toBe(
    "/work-check?day=2026-12-21&show=fine&page=2",
  );
  expect(shownOf("accepted")).toBe("accepted");
  for (const wrong of [undefined, "", "constructor", ["all"]]) expect(shownOf(wrong)).toBe("open");
});

test("each result says why it is there, and who decided", () => {
  expect(whyOf(line)).toBe("Not on any allowed list");
  expect(whyOf({ ...line, tier: "allowed_not_expected" })).toBe("Allowed, not expected");
  expect(whyOf({ ...line, tier: "stopped" })).toBe("Stopped automatically");
  expect(whyOf({ ...line, tier: "expected" })).toBe("On the expected list");
  expect(whyOf({ ...line, tier: "private" })).toBe("Private, not off-task");
});

test("the file has a row for each result, on the clock of the reader", () => {
  const rows = wordsIn(checkColumns("Task", "Asia/Kolkata"), [
    line,
    { ...line, to: null, app: null, tier: "stopped" },
    { ...line, is_work_account: true, state: "accepted_once", decided_by: "Rahul Varma" },
  ]);
  expect(rows[0]).toEqual([
    "Person",
    "Task",
    "Title",
    "From",
    "To",
    "App or website",
    "Minutes",
    "Why flagged",
    "Decision",
  ]);
  expect(rows[1]).toEqual([
    "Karthik Iyer",
    "P001-TSK-004",
    "Prepare invoice",
    "21 Dec 2026, 14:05",
    "21 Dec 2026, 15:40",
    "youtube.com",
    "6",
    "Not on any allowed list",
    "Open",
  ]);
  expect(rows[2]!.slice(4, 6)).toEqual(["—", "—"]);
  expect(rows[3]!.slice(5)).toEqual([
    "youtube.com (work account only)",
    "6",
    "Not on any allowed list",
    "Accepted once by Rahul Varma",
  ]);
});

test("limits of its own stand beside a name", () => {
  const one = { kind: "team", id: "t", name: "Creative", long: null, short: null } as const;
  expect(limitWords(one)).toBe("Creative");
  expect(limitWords({ ...one, long: 30 })).toBe("Creative · long 30 min");
  expect(limitWords({ ...one, long: 30, short: 5 })).toBe("Creative · long 30 min, short 5 min");
});
