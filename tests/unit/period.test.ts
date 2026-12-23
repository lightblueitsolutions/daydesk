import { describe, expect, it } from "vitest";
import { addressOf, daysTyped, periodAsked, periodWords } from "@/modules/activity/period";

const today = "2026-12-22";
const period = (asked: Record<string, string | string[]>) => periodAsked(asked, today);

describe("the period", () => {
  it("is the 7 days before today unless the address asks for another", () => {
    const week = { key: "7", from: "2026-12-15", to: "2026-12-21" };
    expect(period({})).toEqual(week);
    expect(period({ period: "week" })).toEqual(week);
    expect(period({ period: ["1", "30"] })).toEqual(week);
    expect(period({ period: "today" })).toEqual({ key: "today", from: today, to: today });
    expect(period({ period: "1" })).toEqual({ key: "1", from: "2026-12-21", to: "2026-12-21" });
    expect(period({ period: "30" })).toEqual({ key: "30", from: "2026-11-22", to: "2026-12-21" });
    expect(period({ period: "all" })).toEqual({ key: "all", from: null, to: null });
  });

  it("can be any two days that have begun", () => {
    expect(period({ from: "2026-12-01", to: today })).toEqual({ key: "custom", from: "2026-12-01", to: today });
    for (const [from, to] of [
      ["2026-12-05", "2026-12-04"],
      ["2026-12-01", "2026-12-23"],
      ["2026-02-30", "2026-12-01"],
      ["", "2026-12-01"],
    ])
      expect(period({ from: from!, to: to! }).key, `${from} to ${to}`).toBe("7");
  });

  it("has an address of its own, and says which days it is", () => {
    for (const address of ["period=10", "period=all", "from=2026-12-01&to=2026-12-04"])
      expect(addressOf(period(Object.fromEntries(new URLSearchParams(address))))).toBe(address);
    expect(periodWords({ from: "2025-12-29", to: "2026-01-02" }, today)).toBe("29 Dec 2025 to 2 Jan");
    expect(periodWords({ from: "2026-12-04", to: "2026-12-04" }, today)).toBe("4 Dec");
  });
});

it("two days that are typed are checked, each at its own box", () => {
  const typed = (from: string, to: string) => {
    const form = new FormData();
    form.set("from", from);
    form.set("to", to);
    return daysTyped(form, today);
  };
  expect(typed("2026-12-01", today)).toEqual({ key: "custom", from: "2026-12-01", to: today });
  expect(typed("", "")).toEqual({ fields: { from: "Choose a day.", to: "Choose a day." } });
  expect(typed("2026-12-25", today)).toEqual({ fields: { from: "Choose a day up to today." } });
  expect(typed("2026-12-01", "2026-12-23")).toEqual({ fields: { to: "Choose a day up to today." } });
  expect(typed("2026-12-05", "2026-12-04")).toEqual({ fields: { to: "Choose the first day or a later one." } });
});
