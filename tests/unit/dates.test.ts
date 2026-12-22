import { expect, it } from "vitest";
import { dayOf, momentOf } from "@/lib/dates";

it("a day and a moment read the same everywhere, on the clock of the place", () => {
  expect(dayOf("2026-09-03T20:00:00Z", "Asia/Kolkata")).toBe("04 Sep 2026");
  expect(momentOf("2026-12-22T18:35:00Z", "Asia/Kolkata")).toBe("23 Dec 2026, 00:05");
  expect(momentOf("2026-12-22T18:35:00Z", "Europe/London")).toBe("22 Dec 2026, 18:35");
});
