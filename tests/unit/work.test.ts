import { expect, test } from "vitest";
import { noticeWords } from "@/modules/notices/bell";
import { untold } from "@/modules/notices/browser-alerts";
import {
  barOf,
  boardsAsSent,
  change,
  dayRange,
  fileSizeWords,
  ganttDates,
  hoursToMinutes,
  nearDay,
  onlyChanged,
  projectCode,
  taskCode,
  tasksAddress,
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
  expect(said("idle_pause", "inherit", "off")).toBe("changed timer when PC is idle Default → Don't pause");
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
  const tried = (facts: Record<string, string | null>) =>
    noticeWords(
      { ...one, event: "uninstall_tried", facts: { pc: "PC-020", sent_to: null, offline: null, ...facts } },
      told,
    );
  expect(tried({ approver: "40128338", sent_to: "Divya Nair" })).toMatchObject({
    title: "Uninstall attempt on PC-020",
    detail: "Waiting for Divya Nair to approve",
  });
  expect(tried({ approver: "40128999" })!.detail).toBe("Not approved · approver User ID 40128999");
  expect(tried({ approver: "", offline: "yes" })!.detail).toBe("Not approved · the PC was offline");
  const said = (event: string, facts: Record<string, string | number | null>) => {
    const { title, detail } = noticeWords({ ...one, event, facts }, told)!;
    return [title, detail];
  };
  const over = { code: "P001-TSK-006", title: "Arrange insurance", estimate_min: 600, percent: 10 };
  expect(said("task_over_estimate", over)).toEqual([
    "Task over its estimate: P001-TSK-006",
    "Arrange insurance · 10% or more over 10h",
  ]);
  expect(said("task_over_estimate", { ...over, title: null })[1]).toBe("10% or more over 10h");
  const spent = { code: "P001", name: "Container booking", budget_min: 6000, budget_amount: null, currency: "INR" };
  expect(said("over_budget", spent)).toEqual([
    "Project over its budget: P001",
    "Container booking · all of 100h is used",
  ]);
  expect(said("over_budget", { ...spent, budget_min: null, budget_amount: 240000 })[1]).toBe(
    "Container booking · all of ₹2,40,000 is used",
  );
  expect(said("timesheet_waiting", { who: "Kiran Test", week: "2026-12-14" })).toEqual([
    "Timesheet to approve",
    "Kiran Test · week 14–20 Dec",
  ]);
  expect(said("timesheet_decided", { state: "approved", week: "2026-12-14", note: null })).toEqual([
    "Timesheet approved",
    "Week 14–20 Dec",
  ]);
  expect(said("timesheet_decided", { state: "returned", week: "2026-12-28", note: "Friday is missing" })).toEqual([
    "Timesheet rejected",
    'Week 28 Dec – 3 Jan 2027 · "Friday is missing"',
  ]);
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

test("the days of a week, in as few words as they need", () => {
  expect(dayRange("2026-12-22", 6)).toBe("22–28 Dec");
  expect(dayRange("2026-12-28", 6)).toBe("28 Dec–3 Jan");
});

test("an address of a list of tasks holds only what differs from the first view", () => {
  const start = { view: "board", show: "all" } as const;
  expect(tasksAddress("/work-tasks", start)).toBe("/work-tasks");
  expect(tasksAddress("/work-tasks", { view: "gantt", show: "overdue", page: 2 })).toBe(
    "/work-tasks?view=gantt&show=overdue&page=2",
  );
  expect(tasksAddress("/project-P001", { ...start, board: "b1" })).toBe("/project-P001?board=b1");
});

const dated = (start_on: string | null, due_on: string | null, estimate_min: number | null = null) => ({
  start_on,
  due_on,
  estimate_min,
});

test("the Gantt view has 14 columns of 3 days, from two weeks ago", () => {
  const dates = ganttDates(today);
  expect(dates).toHaveLength(14);
  expect([dates[0], dates[1], dates[13]]).toEqual(["2026-12-08", "2026-12-11", "2027-01-16"]);
});

test("a bar goes from the start to the due date, and a missing one comes from the estimate, at 8 hours a day", () => {
  const bar = (...task: Parameters<typeof dated>) => barOf(dated(...task), today);
  expect(bar("2026-12-08", "2026-12-14")).toMatchObject({ column: 0, columns: 3 });
  expect(bar(null, "2026-12-22")).toMatchObject({ from: "2026-12-22", column: 4, columns: 1 });
  expect(bar(null, "2026-12-22", 2400)).toMatchObject({ from: "2026-12-18", column: 3, columns: 2 });
  expect(bar("2026-12-22", null, 960)).toMatchObject({ from: "2026-12-22", to: "2026-12-23" });
  expect(bar(null, null, 960)).toBeUndefined();
});

test("a bar that goes beyond the Gantt view stays at its edge, and keeps its own dates", () => {
  const bar = (...task: Parameters<typeof dated>) => barOf(dated(...task), today);
  expect(bar("2026-08-01", "2026-10-02")).toEqual({ from: "2026-08-01", to: "2026-10-02", column: 0, columns: 1 });
  expect(bar("2026-11-20", "2026-12-24")).toMatchObject({ from: "2026-11-20", column: 0, columns: 6 });
  expect(bar(null, "2027-03-31")).toMatchObject({ to: "2027-03-31", column: 13, columns: 1 });
});

test("the browser tells of what came since the last message and wasn't looked at, the oldest first", () => {
  const notice = (id: string, at: string, seen = false) => ({ id, at, seen, event: "mentioned", facts: {}, link: "/" });
  const notices = [
    notice("newest", "2026-12-22T06:20:00Z"),
    notice("seen", "2026-12-22T06:15:00Z", true),
    notice("new", "2026-12-22T06:10:00.5+00:00"),
    notice("told", "2026-12-22T06:10:00Z"),
  ];
  expect(untold(notices, "2026-12-22T06:10:00Z").map(({ id }) => id)).toEqual(["new", "newest"]);
});
