import { expect, it } from "vitest";
import { graceWords, shiftWords, windowWords } from "@/modules/shifts/shifts";

const shift = (name: string, starts: string, ends: string, grace: number) => ({ id: name, name, starts, ends, grace });
const early = shift("Early", "08:00", "17:00", 15);

it("a shift reads as its name and hours", () => {
  expect(shiftWords(early)).toBe("Early 08:00–17:00");
});

it("a team's grace is said once, and each of them when its shifts differ", () => {
  expect(graceWords([early, shift("Late", "14:00", "23:00", 15)])).toBe("15 min");
  expect(graceWords([early, shift("Late", "14:00", "23:00", 0)])).toBe("15 min, 0 min");
  expect(graceWords([])).toBe("—");
});

it("a lunch window reads as times of the day", () => {
  expect(windowWords({ location: "Head Office", from: 785, to: 830 })).toBe("13:05–13:50");
});
