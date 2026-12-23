import { describe, expect, it } from "vitest";
import { kinds, lossWords, periodWords, rangeWords } from "@/modules/retention/retention";

const about = (kind: string) => kinds.find((one) => one.kind === kind)!;

describe("the words of Data Retention", () => {
  it("say a period in years where they can", () => {
    expect([6, 12, 36].map(periodWords)).toEqual(["6 months", "1 year", "3 years"]);
    expect(kinds.map(({ choices }) => rangeWords(choices))).toEqual([
      "1 year–5 years",
      "6 months–1 year",
      "1 year–5 years",
      "1 year–5 years",
      "1 year–5 years",
      "1 year–5 years",
    ]);
  });

  it("say how much goes tonight", () => {
    expect(lossWords(about("screenshot"), 12, { months: 14, days: 0 })).toBe(
      "This will delete 14 months of screenshots tonight.",
    );
    expect(lossWords(about("recording"), 6, { months: 0, days: 1 })).toBe(
      "This will delete 1 day of recordings tonight.",
    );
    expect(lossWords(about("screenshot"), 12, { months: 0, days: 0 })).toBe(
      "Nothing is old enough to be deleted tonight. From now on, screenshots older than 1 year will be deleted every night.",
    );
  });
});
