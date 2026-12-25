import { expect, test } from "vitest";
import { columnsOf, inFile, type AnyColumn } from "../../src/modules/reports/columns";
import {
  aboutReports,
  chosenWords,
  fileAddress,
  filtersOf,
  pageFiles,
  periodWords,
  reportNamed,
  reportAddress,
  reportNames,
  type Answer,
  type ReportName,
} from "../../src/modules/reports/reports";
import { ownWords, productWords } from "../../src/modules/words/words";

const answer = (more: Partial<Answer> = {}): Answer => ({
  found: 1,
  rows: [],
  from: "2026-12-15",
  to: "2026-12-21",
  one_person: false,
  chosen: {},
  ...more,
});
/** What the page says of one row, with the heads of its columns. */
const said = (name: ReportName, row: Record<string, unknown>, more: Partial<Answer> = {}, words = productWords) =>
  Object.fromEntries(
    inFile(columnsOf(name, answer(more), words)).map(({ head, cell }) => [head, cell(row as never).words]),
  );
const zone = "Asia/Kolkata";
const asha = { person: "Asha Rao", number: "40000001", title: "Office Admin" };
const who = { Person: "Asha Rao", Designation: "Office Admin" };

test("attendance has five columns, and the target only when there is one", () => {
  const row = { ...asha, location: "Head Office", days: 5, silent: 0, worked: 2290, productive: 1557, target: 2700 };
  const five = { ...who, Location: "Head Office", "Days worked": "5 days", Worked: "38h 10m", Productive: "68%" };
  expect(said("attendance", row, { has_target: false })).toEqual(five);
  expect(said("attendance", row, { has_target: true })).toEqual({ ...five, Target: "45h 00m" });
  expect(said("attendance", { ...row, days: 1 })["Days worked"]).toBe("1 day");
});

test("a day that is missing says so, and is never zero", () => {
  const silent = { ...asha, location: "Head Office", days: 0, silent: 3, worked: null, productive: null, target: null };
  expect(said("attendance", silent)).toMatchObject({
    "Days worked": "No data: device offline",
    Worked: "—",
    Productive: "—",
  });
  expect(said("worked", { ...asha, day: "2026-12-21", silent: true })).toEqual({
    ...who,
    Day: "21 Dec 2026",
    Worked: "No data: device offline",
    Idle: "—",
    Break: "—",
    "Private time": "—",
  });
  const day = { day: "2026-12-20", first: null, last: null, zone, status: "no_data", worked: null, productive: null };
  expect(said("attendance", day, { one_person: true })).toEqual({
    Day: "20 Dec 2026",
    "First activity": "—",
    "Last activity": "—",
    Status: "No data: device offline",
    Worked: "—",
    Productive: "—",
  });
});

test("one person's attendance goes day by day, on the clock of their place", () => {
  const day = {
    day: "2026-12-21",
    first: "2026-12-21T04:12:00Z",
    last: "2026-12-21T12:40:00Z",
    zone,
    status: "late",
    worked: 430,
    productive: 215,
  };
  expect(said("attendance", day, { one_person: true })).toEqual({
    Day: "21 Dec 2026",
    "First activity": "09:42",
    "Last activity": "18:10",
    Status: "Late",
    Worked: "7h 10m",
    Productive: "50%",
  });
});

test.each<[ReportName, Record<string, unknown>, Record<string, string>, Partial<Answer>?]>([
  [
    "worked",
    { ...asha, day: "2026-12-21", silent: false, worked: 470, break: 40, idle: null, private: 0 },
    { ...who, Day: "21 Dec 2026", Worked: "7h 50m", Idle: "—", Break: "40m", "Private time": "0m" },
  ],
  [
    "productivity",
    { ...asha, worked: 480, productive: 300, neutral: 120, unproductive: 60, target: 1920 },
    {
      ...who,
      Worked: "8h 00m",
      Productive: "5h 00m",
      Neutral: "2h 00m",
      Unproductive: "1h 00m",
      "Productive share": "63%",
      Target: "32h 00m",
    },
    { has_target: true },
  ],
  [
    "apps",
    { name: "tally.example", kind: "site", people: 3, minutes: 615, share: 12.5 },
    { "App or website": "tally.example", Kind: "Website", People: "3", Time: "10h 15m", Share: "12.5%" },
  ],
  [
    "input",
    { ...asha, keys: 156544, typing_keys: 34000, typing: 200, clicks: 600, mouse: 100 },
    {
      ...who,
      "Typing speed": "34 WPM",
      "Click rate": "6 / min",
      "Mouse active": "1h 40m",
      "Key presses": "1,56,544",
    },
  ],
  [
    "alerts",
    {
      type: "tamper",
      person: null,
      number: null,
      location: "Warehouse",
      area: "Stores",
      times: 3,
      latest: "2026-12-21T04:12:00Z",
      zone,
    },
    {
      Alert: "Tampering",
      Person: "—",
      Location: "Warehouse",
      Area: "Stores",
      Times: "3",
      Latest: "21 Dec 2026, 09:42",
    },
  ],
  [
    "tasktime",
    {
      task: "P001-TSK-001",
      title: "Book a container",
      project: "Sea freight",
      person: "Asha Rao",
      estimate: 480,
      tracked: 392,
    },
    {
      Task: "P001-TSK-001",
      Title: "Book a container",
      Project: "Sea freight",
      Person: "Asha Rao",
      Estimate: "8h",
      Tracked: "6h 32m",
    },
  ],
  [
    "recon",
    {
      day: "2026-12-21",
      ...asha,
      task: "P001-TSK-001",
      app: "movies.example",
      minutes: 14,
      tier: "not_allowed",
      state: "open",
      decided_by: null,
    },
    {
      Day: "21 Dec 2026",
      Person: "Asha Rao",
      Task: "P001-TSK-001",
      "App or website": "movies.example",
      Time: "14m",
      "Why flagged": "Not on any allowed list",
      Decision: "Open",
    },
  ],
  [
    "timesheets",
    { ...asha, week: "2026-12-14", minutes: 2430, state: "submitted", approver: "Rahul Varma" },
    { ...who, Week: "14–20 Dec 2026", Hours: "40h 30m", Status: "Submitted", Approver: "Rahul Varma" },
  ],
  [
    "estimates",
    { task: "TSK-004", title: "File GST return", person: null, estimate: 60, tracked: 90 },
    { Task: "TSK-004", Title: "File GST return", Person: "—", Estimate: "1h", Tracked: "1h 30m", Status: "+50% over" },
    { over_percent: 10 },
  ],
  [
    "budgets",
    {
      project: "P001",
      name: "Sea freight",
      period_min: 90,
      used_min: 600,
      budget_min: 1200,
      budget_amount: null,
      is_over: false,
    },
    {
      Project: "P001",
      Name: "Sea freight",
      "In these days": "1h 30m",
      "Hours used": "10h 00m",
      "Hours budget": "20h",
      Status: "50% used",
    },
    { knows_rates: false, currency: "INR" },
  ],
  [
    "budgets",
    {
      project: "P001",
      name: "Sea freight",
      period_min: 0,
      used_min: 600,
      budget_min: null,
      budget_amount: 50000,
      used_amount: 50000.5,
      unpriced_min: 0,
      is_over: true,
    },
    {
      Project: "P001",
      Name: "Sea freight",
      "In these days": "0m",
      "Hours used": "10h 00m",
      "Hours budget": "—",
      "Money used": "₹50,000.50",
      "Money budget": "₹50,000",
      Status: "Over budget",
    },
    { knows_rates: true, currency: "INR" },
  ],
  [
    "targets",
    { ...asha, week: "2026-12-14", worked: 2290, worked_target: 2700, productive: null, productive_target: null },
    {
      ...who,
      Week: "14–20 Dec 2026",
      Worked: "38h 10m",
      "Worked target": "45h 00m",
      Productive: "—",
      "Productive target": "—",
    },
    { has_worked: true, has_productive: true },
  ],
  [
    "targets",
    { ...asha, week: "2026-12-14", worked: 2290, worked_target: 2700, productive: 1200, productive_target: null },
    { ...who, Week: "14–20 Dec 2026", Worked: "38h 10m", "Worked target": "45h 00m", Productive: "20h 00m" },
    { has_worked: true, has_productive: false },
  ],
  [
    "completion",
    {
      who: "Accounts Executive",
      level: "role",
      words: "20 tasks a month",
      month: "2026-12-01",
      on_time: 12,
      late: 3,
      missed: 1,
      status: "behind",
    },
    {
      Who: "Role: Accounts Executive",
      Target: "20 tasks a month",
      Month: "Dec 2026",
      "On time": "12",
      Late: "3",
      Missed: "1",
      Status: "Behind",
    },
  ],
  [
    "prints",
    {
      at: "2026-12-21T04:12:00Z",
      zone,
      ...asha,
      device: "DEV-001",
      document: null,
      printer: "Office",
      pages: 4,
      copies: 2,
    },
    {
      When: "21 Dec 2026, 09:42",
      Person: "Asha Rao",
      Device: "DEV-001",
      Document: "—",
      Printer: "Office",
      Pages: "4",
      Copies: "2",
    },
  ],
  [
    "usb",
    {
      at: "2026-12-21T04:12:00Z",
      zone,
      kind: "scan",
      person: null,
      number: null,
      device: "DEV-001",
      usb_device: "Scanner",
      event: null,
      file: "bill.pdf",
    },
    {
      When: "21 Dec 2026, 09:42",
      What: "Scanned",
      Person: "—",
      Device: "DEV-001",
      "USB device or scanner": "Scanner",
      File: "bill.pdf",
    },
    { scans: true },
  ],
  [
    "usb",
    {
      at: "2026-12-21T04:12:00Z",
      zone,
      kind: "usb",
      ...asha,
      device: "DEV-001",
      usb_device: "Stick",
      event: "plugged_in",
      file: null,
    },
    {
      When: "21 Dec 2026, 09:42",
      What: "Plugged in",
      Person: "Asha Rao",
      Device: "DEV-001",
      "USB device or scanner": "Stick",
    },
    { scans: false },
  ],
  [
    "live",
    {
      at: "2026-12-21T04:12:00Z",
      zone,
      viewer: "Rahul Varma",
      ...asha,
      device: "DEV-001",
      kind: "video",
      seconds: 130,
    },
    {
      When: "21 Dec 2026, 09:42",
      Viewer: "Rahul Varma",
      Person: "Asha Rao",
      Device: "DEV-001",
      View: "Full screen",
      Length: "2m 10s",
    },
  ],
  [
    "private",
    { day: "2026-12-21", ...asha, private: 75, limit: 60 },
    { Day: "21 Dec 2026", ...who, "Private time": "1h 15m", "Daily limit": "1h 00m", Status: "Over the limit" },
  ],
  [
    "devices",
    {
      device: "DEV-001",
      windows_name: "DESK-1",
      form: "all_in_one",
      use: "personal",
      person: "Asha Rao",
      location: "Head Office",
      area: "Sales",
      seat: "waiting",
      version: "1.2.0",
      last_seen_at: null,
      zone,
      windows: "Windows 11 Pro",
      make: "Make",
      model: "Model",
      processor: "Chip",
      memory_mb: 8192,
      disks: [{ gb: 512, kind: "SSD" }],
    },
    {
      Device: "DEV-001",
      "Windows name": "DESK-1",
      "Used by": "One person",
      Person: "Asha Rao",
      Location: "Head Office",
      Area: "Sales",
      Seat: "Waiting for seat",
      Version: "1.2.0",
      "Last seen": "—",
      Windows: "Windows 11 Pro",
      "Desktop or laptop": "All-in-one",
      "Make, model": "Make Model",
      CPU: "Chip",
      RAM: "8 GB",
      Disks: "512 GB SSD",
      Description: "—",
    },
  ],
])("%s says what happened in the words of the other pages", (name, row, words, more) => {
  expect(said(name, row, more)).toEqual(words);
});

test("Excel gets numbers that it can add up, and writes them as the page does", () => {
  const columns = Object.fromEntries(
    (columnsOf("attendance", answer(), productWords) as AnyColumn[]).map((column) => [column.head, column]),
  );
  const row = { ...asha, location: "Head Office", days: 5, silent: 0, worked: 2290, productive: 1145 };
  const cell = (head: string) => columns[head]!.cell(row as never);
  expect(cell("Worked").value).toBeCloseTo(2290 / 1440, 9);
  expect(cell("Productive")).toMatchObject({ value: 0.5, format: "0%" });
  expect(cell("Days worked").value).toBe(5);
  expect(cell("Person").value).toBeUndefined();
  const day = columnsOf("worked", answer(), productWords)[1]!.cell({ day: "2026-12-21" } as never);
  expect(day.value).toBe(46377);
});

test("every report has a title, and its columns have the company's own words", () => {
  const words = ownWords([
    { word: "task", singular: "Job", plural: "Jobs" },
    { word: "location", singular: "Branch", plural: "Branches" },
  ]);
  expect(Object.keys(aboutReports(words))).toEqual([...reportNames]);
  expect(aboutReports(words).recon[0]).toBe("Job vs activity");
  expect(columnsOf("tasktime", answer(), words)[0]!.head).toBe("Job");
  expect(columnsOf("attendance", answer(), words)[1]!.head).toBe("Branch");
  for (const name of reportNames) {
    const heads = columnsOf(name, answer({ has_target: true, knows_rates: true, scans: true }), words).map(
      ({ head }) => head,
    );
    expect(new Set(heads).size, name).toBe(heads.length);
  }
});

test("an address holds the filters, and what nothing can have is left out", () => {
  const team = "0b0c6d5e-1111-4222-8333-444455556666";
  const filters = filtersOf({
    person: "40000001",
    team,
    project: "p001",
    task: "nonsense!",
    from: "2026-12-01",
    to: "2026-12-07",
  });
  expect(filters).toEqual({ person: "40000001", team, project: "P001", from: "2026-12-01", to: "2026-12-07" });
  expect(reportAddress("apps", filters, 2)).toBe(
    `/report-apps?person=40000001&team=${team}&project=P001&from=2026-12-01&to=2026-12-07&page=2`,
  );
  expect(reportAddress("apps")).toBe("/report-apps");
  expect(filtersOf({ from: "2026-12-07", to: "2026-12-01" })).toEqual({});
  expect(filtersOf({ from: "2025-12-01", to: "2026-12-02" })).toEqual({});
  expect(filtersOf({ from: "2025-12-02", to: "2026-12-02" })).toEqual({ from: "2025-12-02", to: "2026-12-02" });
  expect(filtersOf({ from: "2026-12-01" })).toEqual({});
  expect(fileAddress("apps", "pdf", filters)).toMatch(/^\/report\/apps\/download\?format=pdf&person=40000001/);
});

test("a period and what was chosen, in words", () => {
  expect(periodWords({ from: "2026-12-15", to: "2026-12-21" })).toBe("15–21 Dec 2026");
  expect(periodWords({ from: "2026-11-28", to: "2026-12-04" })).toBe("28 Nov – 4 Dec 2026");
  expect(periodWords({ from: "2026-12-28", to: "2027-01-03" })).toBe("28 Dec 2026 – 3 Jan 2027");
  expect(periodWords({ from: "2026-12-21", to: "2026-12-21" })).toBe("21 Dec 2026");
  expect(chosenWords({ chosen: { task: "TSK-001 Call", team: "Sales" } }, productWords)).toEqual([
    "Team: Sales",
    "Task: TSK-001 Call",
  ]);
});

test("a list with a page of its own never has the name of a report, whose file would come instead", () => {
  expect(pageFiles.filter((name) => reportNamed(name))).toEqual([]);
});
