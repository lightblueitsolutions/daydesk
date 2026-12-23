import { expect, test } from "vitest";
import { noticeWords } from "@/modules/notices/bell";
import {
  boardsAsSent,
  change,
  fileSizeWords,
  hoursToMinutes,
  nearDay,
  onlyChanged,
  projectCode,
  taskCode,
} from "@/modules/work/work";
import { ownWords, productWords } from "@/modules/words/words";

const today = "2026-12-22";

test("a day near today has no year, and one far away has", () => {
  expect(nearDay("2026-12-27", today)).toBe("27 Dec");
  expect(nearDay("2027-01-05", today)).toBe("05 Jan");
  expect(nearDay("2028-01-05", today)).toBe("05 Jan 2028");
  expect(nearDay("2026-01-05", today)).toBe("05 Jan 2026");
  expect(nearDay(null, today)).toBe("—");
});

test("an address leads to a project or a task only when it can be one", () => {
  expect(projectCode("p001")).toBe("P001");
  expect(projectCode("P001-TSK-001")).toBeUndefined();
  expect(taskCode("p001-tsk-004")).toBe("P001-TSK-004");
  expect(taskCode("TSK-0019")).toBe("TSK-0019");
  expect(taskCode("P001")).toBeUndefined();
  expect(taskCode("%2e%2e")).toBeUndefined();
});

test("what was changed on a task, in words", () => {
  const said = (field: string, was: string | null, now_is: string | null) =>
    change({ field, was, now_is }, productWords, today);
  expect(said("created", null, null)).toBe("created the task");
  expect(said("status", "todo", "in_progress")).toBe("changed status To do → In progress");
  expect(said("priority", "low", "urgent")).toBe("changed priority Low → Urgent");
  expect(said("description", null, null)).toBe("edited the description");
  expect(said("due_on", null, "2027-01-05")).toBe("changed due date — → 05 Jan");
  expect(said("estimate_min", "120", "150")).toBe("changed estimate 2h 00m → 2h 30m");
  expect(said("is_billable", "false", "true")).toBe("changed billable No → Yes");
  expect(said("archived", "false", "true")).toBe("archived the task");
  expect(said("archived", "true", "false")).toBe("brought the task back");
  expect(said("file", null, "Offer.pdf")).toBe("attached Offer.pdf");
  expect(said("title", "Old", "New")).toBe("changed title Old → New");
  const jobs = ownWords([{ word: "task", singular: "Job", plural: "Jobs" }]);
  expect(change({ field: "created", was: null, now_is: null }, jobs, today)).toBe("created the job");
});

test("a size is written in KB or MB, as people say it", () => {
  expect(fileSizeWords(300)).toBe("1 KB");
  expect(fileSizeWords(421_888)).toBe("412 KB");
  expect(fileSizeWords(3_250_586)).toBe("3.1 MB");
});

test("hours may be typed with a part of an hour", () => {
  expect(hoursToMinutes("")).toBeNull();
  expect(hoursToMinutes("2")).toBe(120);
  expect(hoursToMinutes("1.5")).toBe(90);
  expect(hoursToMinutes("0,25")).toBe(15);
  expect(hoursToMinutes("-1")).toBeUndefined();
  expect(hoursToMinutes("two")).toBeUndefined();
});

test("each notification says what happened and opens its page", () => {
  const at = "2026-12-22T04:18:00Z";
  const told = { timeZone: "Asia/Kolkata", now: new Date("2026-12-22T06:10:00Z"), words: productWords };
  const one = { id: "1", at, seen: false, link: "/task-P001-TSK-006" };
  expect(
    noticeWords(
      {
        ...one,
        event: "task_assigned",
        facts: { code: "P001-TSK-006", title: "Arrange insurance", due_on: "2026-12-27" },
      },
      told,
    ),
  ).toMatchObject({
    title: "Task assigned: P001-TSK-006",
    detail: "Arrange insurance · due 27 Dec",
    href: "/task-P001-TSK-006",
    kind: "accent",
    at: "09:48",
  });
  expect(
    noticeWords(
      { ...one, event: "task_assigned", facts: { code: "P001-TSK-006", title: "Arrange insurance", due_on: null } },
      told,
    )!.detail,
  ).toBe("Arrange insurance");
  expect(
    noticeWords(
      {
        ...one,
        at: "2026-12-20T04:18:00Z",
        event: "mentioned",
        facts: { code: "P001-TSK-004", by: "Karthik Iyer", words: "Hi @Meera" },
      },
      told,
    ),
  ).toMatchObject({ title: "@mention on P001-TSK-004", detail: 'Karthik Iyer: "Hi @Meera"', at: "20 Dec 09:48" });
  // One that a newer version sent, read by a page that is still open.
  expect(noticeWords({ ...one, event: "something_new", facts: {} }, told)).toBeUndefined();
});

test("a form sends only what the person changed", () => {
  const shown = { title: "Book", due_on: null, labels: ["a", "b"], is_billable: false };
  expect(onlyChanged({ ...shown, labels: ["a", "b"] }, shown)).toEqual({});
  expect(onlyChanged({ ...shown, title: "Book two", labels: ["a"] }, shown)).toEqual({
    title: "Book two",
    labels: ["a"],
  });
});

test("boards are sent when they changed, with those that were taken away", () => {
  const shown = [
    { id: "1", name: "Main" },
    { id: "2", name: "Payment" },
  ];
  expect(boardsAsSent(shown, shown)).toEqual({});
  expect(boardsAsSent([shown[1]!, { id: null, name: "New" }], shown)).toEqual({
    boards: [
      { id: "2", name: "Payment" },
      { id: null, name: "New" },
    ],
    boards_removed: ["1"],
  });
  expect(boardsAsSent([{ id: "1", name: "First" }, shown[1]!], shown).boards_removed).toEqual([]);
});
