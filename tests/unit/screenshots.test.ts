import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { blurredCopy } from "@/modules/screenshots/blur";
import {
  countWords,
  frequencyWords,
  hourFrom,
  hoursShown,
  hourSpan,
  settingWords,
  shotsAddress,
  whoFrom,
  type ShotsDay,
} from "@/modules/screenshots/shots";

const setting = (change: Partial<NonNullable<ShotsDay["setting"]>> = {}) => ({
  level: "default" as const,
  minutes: 5,
  use: "personal" as const,
  location: "Mumbai Branch",
  ...change,
});

describe("the words on Screenshots", () => {
  it("say how often one is taken, and who set that", () => {
    expect(frequencyWords(setting())).toBe("company default 5 min");
    expect(frequencyWords(setting({ level: "company", minutes: 60 }))).toBe("company default 1 hour");
    expect(frequencyWords(setting({ level: "person", minutes: 10 }))).toBe("10 min, set for this person");
    expect(frequencyWords(setting({ level: "location", minutes: 10 }))).toBe("10 min, set for Mumbai Branch");
  });

  it("say which setting switched something on or off, unless it is the company's", () => {
    expect(settingWords(setting({ level: "person" }), "location")).toBe(" (person-level setting beats location)");
    expect(settingWords(setting({ level: "location" }), "location")).toBe(" (Mumbai Branch setting)");
    expect(settingWords(setting(), "location")).toBe("");
    expect(settingWords(null, "location")).toBe("");
  });

  it("count them, and the screens of a device that has several", () => {
    const [one, two, other] = [
      { device: "DEV-019", screen: 1 },
      { device: "DEV-019", screen: 2 },
      { device: "DEV-020", screen: 1 },
    ];
    expect(countWords(6, [one!, two!])).toBe("6 screenshots · DEV-019 (2 screens)");
    expect(countWords(1, [one!, other!])).toBe("1 screenshot · DEV-019, DEV-020");
    expect(countWords(0, [])).toBe("0 screenshots");
  });

  it("show the working day, and all 24 hours only when they are needed", () => {
    const hours = (...some: [number, number][]) => some.map(([hour, shots]) => ({ hour, shots }));
    expect(hoursShown(hours([7, 1], [18, 1]), 7)).toEqual({ from: 7, to: 18 });
    expect(hoursShown(hours([10, 1], [19, 1]), 10)).toEqual({ from: 0, to: 23 });
    // A device that was only locked at night doesn't count, unless that hour is open.
    expect(hoursShown(hours([2, 0], [10, 1]), 10)).toEqual({ from: 7, to: 18 });
    expect(hoursShown(hours([2, 0]), 2)).toEqual({ from: 0, to: 23 });
    // The day began at 02:00, or in the afternoon for someone who works at night.
    expect(hoursShown(hours([0, 1], [10, 1]), 10, 90)).toEqual({ from: 2, to: 25 });
    expect(hoursShown(hours([10, 1]), 10, 90)).toEqual({ from: 7, to: 18 });
    expect(hoursShown(hours([8, 1], [16, 1]), 16, 840)).toEqual({ from: 14, to: 37 });
    expect(hourSpan(9)).toBe("09:00–10:00");
  });
});

it("an address names a person or a device, a day and an hour, and nothing else counts", () => {
  expect(shotsAddress("DEV-002", "2026-12-21", 9)).toBe("/mon-shots?who=DEV-002&day=2026-12-21&hour=9");
  expect(["40128301", "DEV-002", "DEV-1/", "0", "' or 1", ["DEV-002"], undefined].map(whoFrom)).toEqual([
    "40128301",
    "DEV-002",
    null,
    null,
    null,
    null,
    null,
  ]);
  expect(["0", "9", "23", "24", "-1", "9.5", undefined].map(hourFrom)).toEqual([0, 9, 23, null, null, null, null]);
});

it("a blurred copy has the same size, and nothing on it can be read", async () => {
  // Black and white stripes of 6 pixels, about as wide as the lines of a letter.
  const [width, height] = [1920, 1080];
  const raw = Buffer.from(Array.from({ length: width * height }, (_, n) => ((n % width) % 12 < 6 ? 0 : 255)));
  const picture = await sharp(raw, { raw: { width, height, channels: 1 } })
    .webp()
    .toBuffer();
  const { whole, small } = await blurredCopy(picture);
  expect(await sharp(whole).metadata()).toMatchObject({ format: "webp", width, height });
  expect(await sharp(small).metadata()).toMatchObject({ format: "webp", width: 320, height: 180 });
  const contrast = async (of: Buffer) => (await sharp(of).greyscale().stats()).channels[0]!.stdev;
  expect(await contrast(picture)).toBeGreaterThan(100);
  expect(await contrast(whole)).toBeLessThan(5);
});
