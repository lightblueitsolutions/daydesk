import { expect, test } from "vitest";
import { phoneFrom, phoneText } from "../../src/lib/phone";

test.each([
  ["+91 484 000 1100", "+914840001100"],
  ["+91 (0484) 000-1100", "+914840001100"],
  ["0091 98450 00000", "+919845000000"],
  ["+971 4 000 0000", "+97140000000"],
  ["+91 ", ""],
  ["+91", ""],
  ["", ""],
])("%j is kept as %j", (typed, kept) => expect(phoneFrom(typed)).toBe(kept));

test("a number without its country code is not guessed", () => expect(phoneFrom("0484 000 1100")).toBe("04840001100"));

test.each([
  ["+914840001100", "+91 484 000 1100"],
  ["+912200004400", "+91 22 0000 4400"],
  ["+919845000000", "+91 98450 00000"],
  ["+97140000000", "+97140000000"],
])("%s reads %s", (kept, shown) => expect(phoneText(kept)).toBe(shown));
