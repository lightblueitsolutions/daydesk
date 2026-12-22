import { describe, expect, it } from "vitest";
import {
  clockMinutesOff,
  daysOffline,
  isOnline,
  lastSeen,
  matches,
  pcNumber,
  startOfDay,
  stateOf,
  whenOf,
  type Pc,
} from "@/modules/pcs/pc";

const at = whenOf("2026-12-22T11:40:00+05:30", "Asia/Kolkata");
const pc = (change: Partial<Pc> = {}): Pc => ({
  number: "PC-001",
  windowsName: "TEST-01",
  programVersion: "0.1.0",
  seat: "ok",
  use: "personal",
  ownership: "company",
  person: "Asha Test",
  location: "Head Office",
  area: "Sales",
  lastSeenAt: "2026-12-22T11:39:30+05:30",
  clockOffsetSeconds: 0,
  ...change,
});
const seen = (time: string | null) => pc({ lastSeenAt: time });

describe("a PC's status", () => {
  it("is online when it checked in during the last 2 minutes", () => {
    expect(stateOf(seen("2026-12-22T11:38:00+05:30"), at)).toEqual(["success", "Online"]);
    expect(isOnline(seen("2026-12-22T11:37:59+05:30"), at)).toBe(false);
    expect(stateOf(seen("2026-12-22T11:37:59+05:30"), at)).toEqual(["offline", "Offline"]);
    expect(stateOf(seen(null), at)).toEqual(["offline", "Offline"]);
  });

  it("counts offline days by the calendar where the reader is", () => {
    expect(stateOf(seen("2026-12-19T18:52:00+05:30"), at)).toEqual(["offline", "Offline 3 days"]);
    expect(stateOf(seen("2026-12-21T23:59:00+05:30"), at)).toEqual(["offline", "Offline 1 day"]);
    // Still the 21st in London.
    expect(daysOffline(seen("2026-12-22T01:00:00+05:30"), whenOf("2026-12-22T11:40:00+05:30", "Europe/London"))).toBe(
      1,
    );
  });

  it("is waiting for a seat before anything else", () => {
    expect(stateOf(pc({ seat: "waiting" }), at)).toEqual(["warning", "Waiting for seat"]);
  });
});

describe("a PC's times", () => {
  it("shows the time today, the date before that, and the year when it isn't this one", () => {
    expect(lastSeen(seen("2026-12-22T09:05:00+05:30"), at)).toBe("09:05");
    expect(lastSeen(seen("2026-12-19T18:52:00+05:30"), at)).toBe("19 Dec 18:52");
    expect(lastSeen(seen("2025-12-19T18:52:00+05:30"), at)).toBe("19 Dec 2025 18:52");
    expect(lastSeen(seen(null), at)).toBe("—");
    expect(lastSeen(seen("2026-12-22T00:10:00+05:30"), at)).toBe("00:10");
  });

  it("flags a clock more than 5 minutes off, either way", () => {
    expect(clockMinutesOff(pc({ clockOffsetSeconds: 720 }))).toBe(12);
    expect(clockMinutesOff(pc({ clockOffsetSeconds: -720 }))).toBe(12);
    expect(clockMinutesOff(pc({ clockOffsetSeconds: 300 }))).toBe(0);
    expect(clockMinutesOff(pc({ clockOffsetSeconds: 310 }))).toBe(5);
  });

  it("starts the day at midnight where the reader is, also when the clocks change", () => {
    expect(startOfDay(at).toISOString()).toBe("2026-12-21T18:30:00.000Z");
    expect(startOfDay(whenOf("2026-03-29T12:00:00Z", "Europe/London")).toISOString()).toBe("2026-03-29T00:00:00.000Z");
    expect(startOfDay(whenOf("2026-10-25T12:00:00Z", "Europe/London")).toISOString()).toBe("2026-10-24T23:00:00.000Z");
    // There the clocks go from midnight straight to 1 o'clock, so the day starts then.
    expect(startOfDay(whenOf("2026-09-06T15:00:00Z", "America/Santiago")).toISOString()).toBe(
      "2026-09-06T04:00:00.000Z",
    );
  });
});

describe("a PC's number in an address", () => {
  it("is taken in any case, and anything else is no PC", () => {
    expect(pcNumber("PC-001")).toBe("PC-001");
    expect(pcNumber("pc-1000")).toBe("PC-1000");
    for (const other of ["PC-1", "PC-", "%", "PC-001%", "PC-001/x", "PC-" + "1".repeat(3000)])
      expect(pcNumber(other)).toBeUndefined();
  });
});

describe("the filters", () => {
  const offline = seen("2026-12-19T18:52:00+05:30");
  const joined = pc({ seat: "unassigned", use: null, ownership: null, person: null, location: null, area: null });
  const waiting = pc({ seat: "waiting", use: "shared", person: null });
  it.each([
    ["all", [true, true, true]],
    ["personal", [true, false, false]],
    ["shared", [false, false, true]],
    ["unassigned", [false, true, false]],
    ["waiting", [false, false, true]],
    ["offline", [true, false, false]],
  ] as const)("%s", (filter, expected) => {
    expect([offline, joined, waiting].map((one) => matches(one, filter, at))).toEqual(expected);
  });
});
