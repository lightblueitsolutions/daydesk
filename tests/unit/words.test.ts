import { globSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { ownWords, pluralOf, productWords } from "../../src/modules/words/words";

test("a word of the customer takes the place of DayDesk's word, in all its forms", () => {
  const words = ownWords([
    { word: "project", singular: "Job", plural: "Jobs" },
    { word: "location", singular: "HQ", plural: "HQs" },
    { word: "team", singular: "Work Group", plural: "Work Groups" },
  ]);
  expect(words.project).toEqual({ One: "Job", Many: "Jobs", one: "job", many: "jobs" });
  expect(words.location).toEqual({ One: "HQ", Many: "HQs", one: "HQ", many: "HQs" });
  expect(words.team.one).toBe("work group");
  expect(words.task).toEqual({ One: "Task", Many: "Tasks", one: "task", many: "tasks" });
  expect(ownWords([])).toEqual(productWords);
});

test("a plural is suggested", () => {
  const plurals = ["Branch", "Activity", "Bay", "Job", "Box", "Class", "Desk"].map(pluralOf);
  expect(plurals).toEqual(["Branches", "Activities", "Bays", "Jobs", "Boxes", "Classes", "Desks"]);
});

// Settings menu labels stay the same for every customer. A line that must hold DayDesk's own word says why, after
// "words-ok:", on the line itself or the one before.
test("no screen writes a word that a customer can rename", () => {
  const nouns = Object.values(productWords).flatMap(({ One, Many }) => [One, Many]);
  const noun = `(?:${nouns.join("|")})`;
  // Inside quotes, inside a template, or between tags, and never a name in the code such as `location.host`.
  const written = [
    new RegExp(`"[^"]*\\b${noun}\\b[^"]*"`, "i"),
    new RegExp("`[^`]*\\b" + noun + "\\b(?![^{`]*\\})[^`]*`", "i"),
    new RegExp(`>[^<>{}=;]*\\b${noun}\\b[^<>{}=;]*<`, "i"),
    new RegExp(`^\\s*[A-Z][^<>{}=;()"\`]*\\b${noun}\\b[^<>{}=;"\`]*$`, "i"),
  ];
  const names = /^\s*(?:import|export \* from)|from "|^\s*(?:\/\/|\*|\/\*)|^"use |^\s*\w+: [\w.?]+(?: \?\? null)?,$/;
  // One word that is a name in the code or in the database, such as "location" or "location_save".
  const oneName = /(["`])[a-z0-9_:.\-/[\]=]*\1/g;
  const found = globSync("src/**/*.{ts,tsx}")
    .filter((file) => !file.startsWith("src/app/fixtures/") && !file.startsWith("src/modules/console/"))
    .flatMap((file) => {
      const lines = readFileSync(file, "utf8").split("\n");
      return lines
        .map((line, place) => ({ line, place }))
        .filter(({ line, place }) => !/words-ok:/.test(line + (lines[place - 1] ?? "")) && !names.test(line))
        .filter(({ line }) => written.some((form) => form.test(line.replace(oneName, ""))))
        .map(({ line, place }) => `${file}:${place + 1}: ${line.trim()}`);
    });
  expect(found).toEqual([]);
});
