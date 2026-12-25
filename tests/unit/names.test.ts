import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { answeredAs, askedAs, forgetNames, inItsNames } from "../../src/lib/database/names";

test("a function is called by the name and with the values that the database knows", () => {
  expect(askedAs("pc_page", { pc_number: "PC-001", since: null }, "new")).toEqual([
    "device_page",
    { device_number: "DEV-001", since: null },
  ]);
  expect(askedAs("devices_log", { show: "usb" }, "new")).toEqual(["peripherals_log", { show: "usb" }]);
  expect(askedAs("peripherals_log", { show: "usb" }, "old")).toEqual(["devices_log", { show: "usb" }]);
  // A browser at the sign-in is a "device" in both.
  expect(askedAs("session_start", { device: "Mac", browser: "Safari" }, "old")).toEqual([
    "session_start",
    { device: "Mac", browser: "Safari" },
  ]);
  expect(askedAs("device_history", { device_number: "DEV-001" }, "old")).toEqual([
    "pc_history",
    { pc_number: "PC-001" },
  ]);
  expect(askedAs("network_log", { page: 1, device_number: null }, "old")).toEqual([
    "network_log",
    { page: 1, pc_number: null },
  ]);
  expect(askedAs("record_start", { device: "DEV-001", seconds: 30 }, "old")).toEqual([
    "record_start",
    { pc: "PC-001", seconds: 30 },
  ]);
});

test("stored codes change where a code stands, and never what a person typed", () => {
  const typed = {
    name: "no_pc",
    conditions: { days: [1], pc_use: ["shared"] },
    permissions: ["pcs.view", "people.view"],
  };
  const [, asked] = askedAs("rule_save", { rule: null, typed }, "new");
  expect(asked).toEqual({
    rule: null,
    typed: {
      name: "no_pc",
      conditions: { days: [1], device_use: ["shared"] },
      permissions: ["devices.view", "people.view"],
    },
  });
  expect(askedAs("rule_save", asked, "old")[1]).toEqual({ rule: null, typed });
  expect(askedAs("capture_save", { level: "pc", target: "PC-001" }, "new")[1]).toEqual({
    level: "device",
    target: "DEV-001",
  });
  expect(askedAs("report_run", { report: "pcs", filters: {} }, "new")[1]).toEqual({ report: "devices", filters: {} });
});

test("a device number changes where it stands alone, and stays in a sentence and in a name", () => {
  const said = { pc: "PC-031", what: "Watched PC-031", name: "DEMO-PC-01" };
  expect(answeredAs("pc_page", said, "new")).toEqual({
    device: "DEV-031",
    what: "Watched PC-031",
    name: "DEMO-PC-01",
  });
  expect(answeredAs("report_run", { rows: [["PC-031", "PC-1000", "PC-1"]] }, "new")).toEqual({
    rows: [["DEV-031", "DEV-1000", "PC-1"]],
  });
  expect(askedAs("shots_day", { who: "DEV-031" }, "old")[1]).toEqual({ who: "PC-031" });
});

test("the device ID of 16 digits has had its name from the start", () => {
  const page = { deviceNumber: "4820193756102284" };
  for (const names of ["old", "new"] as const) expect(answeredAs("device_page", page, names)).toEqual(page);
});

test("answers come back in the site's own names, and there and back is the same", () => {
  const old = {
    pcs: [{ number: "PC-001", pc_use: "personal", settings: { wholePcSignals: true } }],
    rows: [{ pc: "PC-002", device: "SanDisk", event: "plugged_in" }],
    alerts: [{ type: "pc_silent", pc: "PC-003" }],
    people: [{ now: "no_pc" }],
    title: "{{pc_name}} waits for a seat on a pc",
  };
  const now = {
    devices: [{ number: "DEV-001", device_use: "personal", settings: { wholePcSignals: true } }],
    rows: [{ device: "DEV-002", usb_device: "SanDisk", event: "plugged_in" }],
    alerts: [{ type: "device_silent", device: "DEV-003" }],
    people: [{ now: "no_device" }],
    title: "{{device_name}} waits for a seat on a pc",
  };
  expect(answeredAs("pc_page", old, "new")).toEqual(now);
  expect(answeredAs("device_page", now, "old")).toEqual(old);
  expect(answeredAs("import_choices", ["users", "devices"], "old")).toEqual(["users", "pcs"]);
  expect(answeredAs("sessions_list", [{ device: "Mac" }], "old")).toEqual([{ device: "Mac" }]);
});

test("what an installed program sends keeps its names inside", () => {
  const logs = { usb: [{ device: "SanDisk", event: "removed" }] };
  expect(askedAs("device_upload_batch", { device_key: "k", logs }, "new", true)[1]).toEqual({ device_key: "k", logs });
  expect(askedAs("device_enrol", { pc_name: "OFFICE-1" }, "new", true)[1]).toEqual({ device_name: "OFFICE-1" });
});

const says = (code: string) => vi.fn(async () => Response.json({ code }));

beforeEach(forgetNames);
afterEach(() => vi.unstubAllGlobals());

test("while the database changes its names the question is asked again, and nothing is asked twice that was understood", async () => {
  vi.useFakeTimers();
  // At first it still has the old names. Then it changes them between the look and the question.
  const look = vi.fn().mockImplementationOnce(says("42501")).mockImplementation(says("PGRST202"));
  vi.stubGlobal("fetch", look);
  const ask = vi.fn(async (name: string) => (name === "device_page" ? { data: { device: 1 } } : { code: "PGRST202" }));
  const asked = inItsNames("device_page", {}, ask, (answer) => ("code" in answer ? answer.code : undefined));
  await vi.runAllTimersAsync();
  const { answer, own, refusal } = await asked;
  expect(own((answer as { data: unknown }).data)).toEqual({ device: 1 });
  expect(refusal("device_use")).toBe("device_use");
  expect(ask.mock.calls.map(([name]) => name)).toEqual(["pc_page", "device_page"]);
  // The new names are for good: no more looking.
  await inItsNames("device_page", {}, ask, () => undefined);
  expect(look).toHaveBeenCalledTimes(2);
  vi.useRealTimers();
});

test("a database that still has the old names is asked with them, and its answers and refusals come back in the new ones", async () => {
  vi.stubGlobal("fetch", vi.fn(says("42501")));
  const ask = vi.fn(async () => ({ data: { pc: 1 } }));
  const { answer, own, refusal } = await inItsNames("device_page", { device_number: "PC-001" }, ask, () => undefined);
  expect(ask.mock.calls).toEqual([["pc_page", { pc_number: "PC-001" }]]);
  expect(own(answer.data)).toEqual({ device: 1 });
  expect(["pc_use", "username", "invalid: pc_seats", "forbidden"].map(refusal)).toEqual([
    "device_use",
    "username",
    "invalid: device_seats",
    "forbidden",
  ]);
});

test("an alert for the screen of a device gets its words, and everything else for the program stays", async () => {
  vi.stubGlobal("fetch", says("42501"));
  const data = {
    settings: { wholePcSignals: true, pc: 1 },
    commands: [
      { name: "alert", type: "pc_silent", pc: "PC-001" },
      { name: "block", device: "SanDisk" },
    ],
  };
  const { own } = await inItsNames(
    "device_check_in",
    {},
    async () => ({}),
    () => undefined,
    true,
  );
  expect(own(data)).toEqual({
    ...data,
    commands: [{ name: "alert", type: "device_silent", device: "DEV-001" }, data.commands[1]],
  });
});

test("an answer that says nothing about the names isn't taken for one, and everyone shares one look", async () => {
  const look = vi.fn().mockImplementationOnce(says("57014")).mockImplementation(says("42501"));
  vi.stubGlobal("fetch", look);
  const ask = vi.fn(async () => ({}));
  await Promise.all([1, 2, 3].map(() => inItsNames("device_page", {}, ask, () => undefined)));
  expect(ask.mock.calls).toEqual([1, 2, 3].map(() => ["pc_page", {}]));
  expect(look).toHaveBeenCalledTimes(2);
});

test("without an answer about the names the site goes on with its own", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  const ask = vi.fn(async () => ({}));
  await inItsNames("device_page", { device_number: "PC-001" }, ask, () => undefined);
  expect(ask).toHaveBeenCalledWith("device_page", { device_number: "PC-001" });
});
