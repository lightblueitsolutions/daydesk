import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkPlan } from "../../scripts/check-plan.ts";

const read = (name: string) => readFileSync(new URL(`../../docs/${name}`, import.meta.url), "utf8");
const docs = {
  architecture: read("04-architecture.md"),
  screens: read("03-screens.md"),
  plan: read("06-build-plan.md"),
};

describe("the build plan", () => {
  it("places all 98 stories once and every screen", () => {
    const result = checkPlan(docs);
    expect(result.stories).toHaveLength(98);
    expect(result.screens).toHaveLength(80 + 13);
    expect(result.problems).toEqual([]);
  });

  it("notices a missing story", () => {
    const plan = docs.plan.replace("- **Stories:** J1, J3.", "- **Stories:** J1.");
    expect(checkPlan({ ...docs, plan }).problems).toEqual(["Story J3 is in no milestone"]);
  });

  it("notices a story placed twice", () => {
    const plan = docs.plan.replace("- **Stories:** J1, J3.", "- **Stories:** J1, J2, J3.");
    expect(checkPlan({ ...docs, plan }).problems).toEqual(["Story J2 is in M0.4 and M0.5"]);
  });

  it("notices a screen in no milestone", () => {
    const plan = docs.plan.replace("S75, S76, S77; X1", "S75, S77; X1");
    expect(checkPlan({ ...docs, plan }).problems).toEqual(["Screen S76 is in no milestone"]);
  });
});
