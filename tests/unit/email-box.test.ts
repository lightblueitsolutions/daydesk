import { describe, expect, it } from "vitest";
import {
  isAddress,
  matched,
  optionsFor,
  recipientsFrom,
  splitTyped,
  withChosen,
  type Chosen,
} from "../../src/modules/email-box/chosen";

const meera: Chosen = { user: "1", name: "Meera Pillai", email: "meera@x.example" };
const sent = (chosen: Chosen[], left = "") => {
  const typed = new FormData();
  typed.set("to", JSON.stringify(chosen));
  typed.set("to_typed", left);
  return recipientsFrom(typed, "to", "Add someone.");
};

describe("the email box", () => {
  it("sends people as people, and addresses as they were typed", () => {
    expect(sent([meera, { email: "a@outside.example" }])).toEqual([{ user: "1" }, { email: "a@outside.example" }]);
  });

  it("takes a whole address that was left in it, and names half a name", () => {
    expect(sent([], " a@outside.example ")).toEqual([{ email: "a@outside.example" }]);
    expect(sent([meera], "MEERA@x.example")).toEqual([{ user: "1" }]);
    expect(sent([meera], "meera p")).toEqual({ problem: "'meera p' is not a person or a full email address." });
    expect(sent([])).toEqual({ problem: "Add someone." });
  });

  it("takes several that are pasted, and leaves what isn't one", () => {
    expect(splitTyped("a@x.example; b@x.example, ,meera")).toEqual({
      addresses: ["a@x.example", "b@x.example"],
      rest: "meera",
    });
  });

  it("adds nobody twice", () => expect(withChosen([meera], { email: "Meera@X.example" })).toEqual([meera]));

  it.each([
    ["name@company.com", true],
    ["name@company", false],
    ["two words@company.com", false],
    ["<a@b.com>", false],
  ])("%s is an address: %s", (typed, is) => expect(isAddress(typed)).toBe(is));

  it("marks the words that were typed", () => {
    expect(matched("Meera Pillai", "pill MEE").filter(({ is }) => is)).toEqual([
      { text: "Mee", is: true },
      { text: "Pill", is: true },
    ]);
    expect(matched("a.b", "(")).toEqual([{ text: "a.b", is: false }]);
  });

  it("offers the people who fit, and an address only when it is nobody's", () => {
    const people = [{ id: "1", name: "Meera Pillai", email: "meera@x.example", title: null }];
    expect(optionsFor("mee", people, [])).toEqual([meera]);
    expect(optionsFor("mee", people, [meera])).toEqual([]);
    expect(optionsFor("Meera@x.example", people, [])).toEqual([meera]);
    expect(optionsFor("a@b.example", [], [])).toEqual([{ email: "a@b.example" }]);
    expect(optionsFor("a@b.example", [], [{ email: "A@b.example" }])).toEqual([]);
  });
});
