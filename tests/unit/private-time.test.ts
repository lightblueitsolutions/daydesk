import { expect, test } from "vitest";
import { whyNot } from "@/modules/ai/tools";
import { devicesIn, sinceWhen, timerIn, withPage } from "@/modules/private-time/private-time";
import type { TimerNow } from "@/modules/work/timer";

const device = (name: string, since = "2026-12-24T08:35:00Z") => ({ device: name, since });

test("the notice names every device on which Private time is on", () => {
  expect(devicesIn([device("DEV-031")])).toBe("DEV-031");
  expect(devicesIn([device("DEV-031"), device("DEV-040")])).toBe("DEV-031 and DEV-040");
  expect(devicesIn([device("DEV-031"), device("DEV-040"), device("DEV-041")])).toBe("DEV-031, DEV-040 and DEV-041");
});

test("it says since when, with the day when that wasn't today", () => {
  const now = new Date("2026-12-24T09:00:00Z");
  expect(sinceWhen([device("DEV-031")], "Asia/Kolkata", now)).toBe("14:05");
  expect(sinceWhen([device("DEV-031", "2026-12-23T08:35:00Z")], "Asia/Kolkata", now)).toBe("23 Dec 14:05");
  // The one that has been on longest.
  expect(sinceWhen([device("DEV-040", "2026-12-24T07:00:00Z"), device("DEV-031")], "Asia/Kolkata", now)).toBe("12:30");
});

test("a running timer shows as waiting at once, before the job has looked at it", () => {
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
  expect(timerIn(now, [])).toBe(now);
  expect(timerIn(now, [device("DEV-031")])!.timer).toEqual({ ...timer, state: "private" });
  const paused = { ...now, timer: { ...now.timer!, state: "paused" as const } };
  expect(timerIn(paused, [device("DEV-031")])).toBe(paused);
  expect(timerIn({ ...now, timer: null }, [device("DEV-031")])!.timer).toBeNull();
  expect(timerIn(undefined, [device("DEV-031")])).toBeUndefined();
  // Without the notice the timer doesn't say either that Private time is on.
  const waits = { ...now, timer: { ...now.timer!, state: "private" as const } };
  expect(timerIn(waits, [])!.timer).toEqual({ ...timer, state: "paused" });
});

test("an AI assistant hears why it can't start a timer", () => {
  expect(whyNot("private_time")).toMatch(/^Private time is on\. .*end/i);
});

test("a page that came without an answer keeps the notice, and one with an answer changes it", () => {
  const on = [device("DEV-031")];
  expect(withPage(on, undefined)).toBe(on);
  expect(withPage(on, [])).toEqual([]);
  expect(withPage([], on)).toBe(on);
  expect(withPage([], undefined)).toEqual([]);
});
