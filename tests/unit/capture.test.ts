import { describe, expect, it } from "vitest";
import { every, frequencies, nameAmong, shotsWords } from "@/modules/capture/capture";

it("two people of the same name are told apart by their number", () => {
  const people = [
    { name: "Asha Rao", more: "40000001" },
    { name: "Asha Rao", more: "40000002" },
    { name: "Biju George", more: "40000003" },
  ];
  expect(people.map((one) => nameAmong(one, people))).toEqual([
    "Asha Rao · 40000001",
    "Asha Rao · 40000002",
    "Biju George",
  ]);
});

describe("how often screenshots are taken", () => {
  it("has the 15 choices of the prototype, in its words", () => {
    expect(frequencies.map(every)).toEqual([
      "1 min",
      "2 min",
      "5 min",
      "10 min",
      "15 min",
      "20 min",
      "30 min",
      "45 min",
      "1 hour",
      "1.5 hours",
      "2 hours",
      "2.5 hours",
      "3 hours",
      "3.5 hours",
      "4 hours",
    ]);
  });

  it.each([
    [{ level: "device", minutes: 5, blur: false, off: false }, "personal", "5 min (this device)"],
    [{ level: "location", minutes: 15, blur: false, off: false }, "personal", "15 min (Warehouse)"],
    [{ level: "role", minutes: 20, blur: false, off: false }, "personal", "20 min (role)"],
    [{ level: "person", minutes: 10, blur: true, off: false }, "personal", "10 min, blurred (person)"],
    [{ level: "person", minutes: 10, blur: true, off: true }, "personal", "Off (person)"],
    [{ level: "company", minutes: 5, blur: false, off: false }, "personal", "5 min (company default)"],
    [{ level: "company", minutes: 5, blur: false, off: false }, "multi_user", "Per account"],
    [{ level: "default", minutes: 15, blur: false, off: false }, "shared", "15 min (company default, Shared)"],
  ] as const)("One device says %o on a %s device as %s", (shots, use, words) => {
    expect(shotsWords(shots, use, "Warehouse")).toBe(words);
  });
});
