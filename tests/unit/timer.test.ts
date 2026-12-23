import { expect, test } from "vitest";
import { clockTime, minutesOf, movedOn, type TimerNow } from "@/modules/work/timer";

test("a running clock shows hours, minutes and seconds", () => {
  expect(clockTime(0)).toBe("00:00:00");
  expect(clockTime(65)).toBe("00:01:05");
  expect(clockTime(36_000)).toBe("10:00:00");
});

test("a corrected time is typed the way it is shown, or as a number of hours", () => {
  expect(minutesOf("11h 00m")).toBe(660);
  expect(minutesOf("7h 5m")).toBe(425);
  expect(minutesOf("7H5M")).toBe(425);
  expect(minutesOf("2h")).toBe(120);
  expect(minutesOf("45m")).toBe(45);
  expect(minutesOf("90 min")).toBe(90);
  expect(minutesOf("1:30")).toBe(90);
  expect(minutesOf("1.5")).toBe(90);
  expect(minutesOf("0")).toBe(0);
  for (const wrong of ["", "h", "-1", "two hours", "1h 75m", "1:75", "7 5"])
    expect(minutesOf(wrong), wrong).toBeUndefined();
});

test("the page is renewed when the timer did something, and not because a minute went by", () => {
  const timer = {
    id: "e1",
    code: "TSK-0001",
    title: "Call",
    project: null,
    state: "running",
    seconds: 60,
    pauses: true,
  };
  const now = { safety_hours: 10, tells_idle: true, timer, stopped: null } as TimerNow;
  const later = (more: Partial<typeof timer>): TimerNow => ({ ...now, timer: { ...now.timer!, ...more } as never });
  expect(movedOn(now, later({ seconds: 120 }))).toBe(false);
  expect(movedOn(now, later({ state: "idle" }))).toBe(true);
  expect(movedOn(now, later({ id: "e2" }))).toBe(true);
  expect(movedOn(now, { ...now, timer: null })).toBe(true);
  expect(movedOn({ ...now, timer: null }, { ...now, timer: null })).toBe(false);
  expect(movedOn(now, { ...now, timer: null, stopped: { id: "e1", code: "TSK-0001", hours: 10 } })).toBe(true);
});
