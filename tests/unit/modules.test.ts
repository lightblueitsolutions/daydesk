import { describe, expect, it } from "vitest";
import { progressWords, stepsIn } from "@/modules/checklist/steps";
import { aboutKinds } from "@/modules/import/kinds";
import { settingsFor } from "@/modules/settings/pages";
import { productWords } from "@/modules/words/words";

const onlyWork = { monitoring: false, work: true };
const onlyMonitoring = { monitoring: true, work: false };

describe("a company with one module", () => {
  it("has the settings of that module alone", () => {
    const shared = ["company.view", "masters.view", "masters.manage", "roles.view"];
    const pages = (...rights: string[]) =>
      settingsFor([...shared, ...rights]).flatMap((group) => group.pages.map(({ href }) => href));
    expect(pages("work.view")).toContain("/work-fields");
    expect(pages("capture.view")).not.toContain("/work-fields");
    const about = (has: typeof onlyWork) =>
      settingsFor([...shared, "work.view"])
        .flatMap((group) => group.pages.map((page) => page.about(productWords, has)))
        .join("\n");
    expect(about(onlyWork)).not.toMatch(/idle|shift|mode|capture/i);
    expect(about(onlyMonitoring)).not.toMatch(/task timers|project templates/);
  });

  it("counts only the steps of the checklist that it has", () => {
    const done = { locations: true, areas: true, teams: false, users: false };
    expect(progressWords(done)).toBe("2 of 4 done");
    expect(stepsIn(done).map(({ step }) => step)).toEqual(["locations", "areas", "teams", "users"]);
    expect(progressWords({ ...done, profile: true, program: false })).toBe("3 of 6 done");
  });

  it("imports people without what belongs to the other module", () => {
    const heads = (has: typeof onlyWork) => aboutKinds(productWords, has).users.columns.map(({ head }) => head);
    expect(heads(onlyWork)).not.toContain("Mode");
    expect(heads(onlyWork)).toContain("Work login");
    expect(heads(onlyMonitoring)).not.toContain("Work login");
    expect(heads(onlyMonitoring)).toContain("Mode");
  });
});
