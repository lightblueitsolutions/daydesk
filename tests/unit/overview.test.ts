import { describe, expect, it } from "vitest";
import { dateIn, daysAfter, latestDay } from "@/modules/activity/day";
import { addressOf, idOf, slotsOf } from "@/modules/overview/overview";
import { startsAt } from "@/modules/sign-in/addresses";

describe("a day's letters", () => {
  it("become the pieces of 10 minutes, without the empty ones", () => {
    expect(slotsOf(`${".".repeat(54)}pnuibxl${".".repeat(83)}`)).toEqual([
      { minute: 540, kind: "productive", device: null },
      { minute: 550, kind: "neutral", device: null },
      { minute: 560, kind: "unproductive", device: null },
      { minute: 570, kind: "idle", device: null },
      { minute: 580, kind: "break", device: null },
      { minute: 590, kind: "private", device: null },
      { minute: 600, kind: "locked", device: null },
    ]);
    expect(slotsOf(null)).toEqual([]);
  });
});

describe("an address", () => {
  it("holds what is chosen, and nothing for the first page", () => {
    expect(addressOf("/mon-home", { team: undefined, page: 1 })).toBe("/mon-home");
    expect(addressOf("/mon-home", { team: "a", page: 2 })).toBe("/mon-home?team=a&page=2");
  });

  it("gives an ID only when it can be one", () => {
    const id = "0a1b2c3d-0000-4000-8000-00000000000F";
    expect(idOf(id)).toBe(id.toLowerCase());
    for (const typed of ["ho", `${id}'`, "", undefined, [id]]) expect(idOf(typed)).toBeUndefined();
  });
});

it("a person starts on the page that is theirs", async () => {
  const start = (says: string | null) => startsAt(async () => says, "127.0.0.1", undefined);
  expect(await Promise.all(["monitor", "work", "profile", null].map(start))).toEqual([
    "/mon-home",
    "/work-my",
    "/me-profile",
    "/me-profile",
  ]);
});

it("the page of a person whose day has begun already opens on it, and never on a day that hasn't begun anywhere", () => {
  const ahead = dateIn("Pacific/Kiritimati");
  const before = daysAfter(ahead, -1);
  expect(latestDay(ahead, before)).toBe(ahead);
  expect(latestDay(daysAfter(ahead, 1), before)).toBe(before);
  expect(latestDay(daysAfter(before, -3), before)).toBe(before);
  expect(latestDay(undefined, before)).toBe(before);
});
