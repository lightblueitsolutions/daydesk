import { describe, expect, it } from "vitest";
import { duration } from "@/lib/formats";
import {
  chosenDay,
  clickRate,
  dateIn,
  dayLabel,
  daysToChoose,
  columnHours,
  hoursShown,
  placeOf,
  known,
  nameAmong,
  productiveShare,
  typingSpeed,
  type Figures,
  type Slot,
} from "@/modules/activity/day";

const figures = (some: Partial<Figures>): Figures => ({
  state: "complete",
  first_at: null,
  last_at: null,
  worked: 0,
  idle: 0,
  idle_discarded: false,
  break: 0,
  private: 0,
  productive: 0,
  unproductive: 0,
  keys: 0,
  typing_keys: 0,
  typing: 0,
  clicks: 0,
  mouse: 0,
  extra: 0,
  late: null,
  shift_from: null,
  shift_to: null,
  ...some,
});
const today = "2026-12-22";

it("lengths of time read as 7h 50m", () => {
  expect([470, 59.4, 59.6, 0, 605].map(duration)).toEqual(["7h 50m", "59m", "1h 00m", "0m", "10h 05m"]);
});

describe("typing and mouse", () => {
  it("5 key presses are a word, and under 5 typing minutes there is no speed", () => {
    expect(typingSpeed(figures({ typing_keys: 1000, typing: 5 }))).toBe(40);
    expect(typingSpeed(figures({ typing_keys: 1000, typing: 4 }))).toBeNull();
  });
  it("the click rate is over the minutes with the mouse", () => {
    expect(clickRate(figures({ clicks: 90, mouse: 10 }))).toBe(9);
    expect(clickRate(figures({}))).toBeNull();
  });
});

it("a day without data has no figures, and a day of Private time only has no share of nothing", () => {
  expect(known(figures({ state: "no_data" }))).toBeNull();
  expect(known(null)).toBeNull();
  expect(known(figures({ worked: 1 }))).not.toBeNull();
  expect(productiveShare({ productive: 1, worked: 3 })).toBe("33%");
  expect(productiveShare({ productive: 0, worked: 0 })).toBeNull();
});

describe("the day", () => {
  it("is yesterday unless the address asks for a real one that has begun", () => {
    expect(chosenDay("2026-12-22", today)).toBe("2026-12-22");
    expect(chosenDay("2026-03-01", today)).toBe("2026-03-01");
    for (const wrong of [undefined, "", "2026-12-23", "2026-02-30", "2026-13-01", "21 Dec", ["2026-12-20"]])
      expect(chosenDay(wrong, today)).toBe("2026-12-21");
    expect(chosenDay(undefined, "2027-01-01")).toBe("2026-12-31");
  });
  it("can be today or one of the 30 before it, and an older one stays in the list once it is open", () => {
    const days = daysToChoose("2026-12-21", today);
    expect([days.length, days[0], days.at(-1)]).toEqual([31, "2026-11-22", today]);
    expect(daysToChoose("2026-10-05", today).slice(0, 2)).toEqual(["2026-10-05", "2026-11-22"]);
  });
  it("is written like the prototype's, with the year when it is another one", () => {
    expect(dayLabel("2026-12-21", today)).toBe("Mon 21 Dec");
    expect(dayLabel(today, today)).toBe("Tue 22 Dec (today)");
    expect(dayLabel("2025-12-05", today)).toBe("Fri 5 Dec 2025");
  });
  it("is the date where the reader is", () => {
    const late = new Date("2026-12-22T20:00:00Z");
    expect([dateIn("Asia/Kolkata", late), dateIn("Europe/London", late)]).toEqual(["2026-12-23", "2026-12-22"]);
  });
});

const workingDay = { from: 7 * 60, to: 23 * 60 };
it("the bar runs from 07:00 to 23:00, and over the whole day for someone who worked outside that", () => {
  const at = (minute: number): Slot => ({ minute, kind: "neutral", device: "DEV-001" });
  expect(hoursShown([])).toMatchObject(workingDay);
  expect(hoursShown([at(7 * 60), at(22 * 60 + 50)])).toMatchObject(workingDay);
  expect(hoursShown([at(6 * 60 + 50)])).toMatchObject({ from: 0, to: 1440 });
  expect(hoursShown([at(23 * 60)])).toMatchObject({ from: 0, to: 1440 });
  expect(hoursShown([at(9 * 60)], [{ minute: 380, words: "Tampering" }])).toMatchObject({ from: 0, to: 1440 });
  expect(hoursShown([at(9 * 60)], [{ minute: 560, words: "Tampering" }])).toMatchObject(workingDay);
  // A device that was only left on overnight.
  for (const kind of ["locked", "idle"] as const) expect(hoursShown([{ ...at(0), kind }])).toMatchObject(workingDay);
});

it("the bar begins where the person's day does, so work after midnight stands at its end", () => {
  const at = (minute: number): Slot => ({ minute, kind: "neutral", device: "DEV-001" });
  const late = [at(10 * 60), at(20)];
  expect(hoursShown(late, [], 120)).toEqual({
    from: 120,
    to: 1560,
    axis: ["02:00", "08:00", "14:00", "20:00", "02:00"],
  });
  expect(hoursShown(late, [], 0).axis).toEqual(["00:00", "06:00", "12:00", "18:00", "24:00"]);
  // The evening of someone who works at night comes before their morning, also when both are within 07:00 to 23:00.
  expect(hoursShown([at(22 * 60), at(7 * 60)], [], 840)).toMatchObject({ from: 840, to: 2280 });
  expect(hoursShown([at(9 * 60)], [], 120)).toMatchObject(workingDay);
  expect(hoursShown([at(9 * 60)], [], 1380)).toMatchObject(workingDay);
  expect([placeOf(10 * 60, 120), placeOf(20, 120), placeOf(120, 120), placeOf(20, 0)]).toEqual([480, 1340, 0, 20]);
  // Half of the shifts give a start at half past, and some an odd minute. The bar has pieces of 10 minutes.
  expect(hoursShown(late, [], 97)).toEqual({
    from: 90,
    to: 1530,
    axis: ["01:30", "07:30", "13:30", "19:30", "01:30"],
  });
  // An hour has one column, and the one in which a day ends and begins stands at the end.
  expect(columnHours(hoursShown(late, [], 90))).toEqual([...Array.from({ length: 22 }, (_, n) => n + 2), 0, 1]);
  expect(columnHours(hoursShown(late, [], 0))).toEqual(Array.from({ length: 24 }, (_, n) => n));
  expect(columnHours(hoursShown([]))).toEqual(Array.from({ length: 17 }, (_, n) => n + 7));
});

it("a first name stands for a person on the bars, unless two of them share it", () => {
  const person = (number: string, name: string, short: string) => ({ number, name, short });
  const people = [
    person("1", "Asha Nair", "Asha"),
    person("2", "Asha Menon", "Asha"),
    person("3", "Rahul Varma", "Rahul"),
  ];
  expect(people.map((one) => nameAmong(one, people))).toEqual(["Asha Nair", "Asha Menon", "Rahul"]);
});
