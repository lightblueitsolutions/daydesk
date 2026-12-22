import { expect, it } from "vitest";
import { dayOf, momentOf, shortMomentOf } from "@/lib/dates";
import { shortDay } from "@/lib/formats";

it("a day and a moment read the same everywhere, on the clock of the place", () => {
  expect(dayOf("2026-09-03T20:00:00Z", "Asia/Kolkata")).toBe("04 Sep 2026");
  expect(momentOf("2026-12-22T18:35:00Z", "Asia/Kolkata")).toBe("23 Dec 2026, 00:05");
  expect(momentOf("2026-12-22T18:35:00Z", "Europe/London")).toBe("22 Dec 2026, 18:35");
});

it("a list leaves the year out only while it is this year", () => {
  const now = new Date("2026-12-22T18:35:00Z");
  expect(shortMomentOf("2026-12-22T05:35:00Z", "Asia/Kolkata", now)).toBe("22 Dec 11:05");
  expect(shortMomentOf("2026-12-31T20:00:00Z", "Asia/Kolkata", now)).toBe("01 Jan 2027, 01:30");
  expect(shortDay("2026-12-31", now)).toBe("31 Dec");
  expect(shortDay("2027-01-31", now)).toBe("31 Jan 2027");
});
