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

const noun = new RegExp(
  `\\b(?:${Object.values(productWords)
    .flatMap(({ One, Many }) => [One, Many])
    .join("|")})\\b`,
  "i",
);
// A name in the code or in the database, such as "location_save" or "./areas".
const oneName = /^["'`][a-z0-9_:.\-/[\]=@]*["'`]$/;
const comment = /^\s*(?:\/\/|\*|\/\*)/;

/** The words of a line that a person reads: inside quotes, between or after tags, or on a line of their own. */
function wordsOn(line: string) {
  const quotes = (line.match(/"[^"]*"|`[^`]*`|'[^']*'/g) ?? []).map((text) => text.replace(/\$\{[^}]*\}/g, ""));
  const said = /(?:label|title|placeholder|alt|head|hint|detail|description|text)(?:=|: )(["'])([^"']*)\1/g;
  return [
    ...quotes.filter((text) => !oneName.test(text)),
    ...[...line.matchAll(said)].map((match) => match[2]!),
    ...(line.match(/(?<!=)>[^<>{}=;]*(?=<|$|\{)/g) ?? []),
    ...(line.match(/\}[^<>{}=;"'`:?]*(?=<\/|\{|$)/g) ?? []),
    ...(line.match(/^\s*[A-Z][^<>{}=;()"`]*(?=[<{.(]|$)/) ?? []),
  ];
}
const writes = (line: string) => !comment.test(line) && wordsOn(line).some((text) => noun.test(text));

test.each([
  "<p>{n} tasks</p>",
  "<p>No tasks (yet)</p>",
  '<nav aria-label="tasks">',
  "const empty = 'No teams yet';",
  "const add = `Add ${one} area`;",
  "          Every location stands here.",
  '{ head: "Area", cell },',
])("the search below finds the word in %s", (line) => expect(writes(line)).toBe(true));

test.each([
  'import { x } from "@/modules/teams/data";',
  "location: row.area?.name ?? null,",
  "const { area, team } = words;",
  "return places.map((area) => area.id);",
])("the search below leaves %s alone", (line) => expect(writes(line)).toBe(false));

// Settings menu labels stay the same for every customer. A line that must hold DayDesk's own word says why, after
// "words-ok:", on the line itself or the one before.
test("no screen writes a word that a customer can rename", () => {
  const found = globSync("src/**/*.{ts,tsx}")
    .filter((file) => !file.startsWith("src/app/fixtures/") && !file.startsWith("src/modules/console/"))
    .flatMap((file) => {
      const lines = readFileSync(file, "utf8").split("\n");
      return lines
        .map((line, place) => ({ line, place }))
        .filter(({ line, place }) => !/words-ok:/.test(line + (lines[place - 1] ?? "")) && writes(line))
        .map(({ line, place }) => `${file}:${place + 1}: ${line.trim()}`);
    });
  expect(found).toEqual([]);
});
