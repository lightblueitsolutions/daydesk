import "server-only";

import type { Cell } from "@/lib/files/cell";
import { excelFile } from "@/lib/files/excel";
import { duration } from "@/lib/formats";
import type { Words } from "@/modules/words/words";
import { getProfile, getProfiles, getUsed } from "./data";
import {
  linesOf,
  pickOf,
  verdicts,
  verdictWords,
  type Category,
  type Line,
  type ProfilesPage,
  type UsedThere,
} from "./list";
import {
  columnHeads,
  heads,
  keysTab,
  mostColumns,
  nameInSheet,
  question,
  sheetLines,
  type SheetColumn,
  type SheetLine,
} from "./sheet-rows";

export type FilledSheet = {
  /** "all", or the line that it is for. */
  key: string;
  page: ProfilesPage;
  categories: Category[];
  choices: { key: string; head: string }[];
  columns: Pick<SheetColumn, "key" | "head">[];
  rows: SheetLine[];
};

/** The sheet for one line of the page, or for all of them. Nothing: there is no such line, or the reader may not change profiles. */
export async function getSheet(asked: string, words: Words): Promise<FilledSheet | undefined> {
  const [page, blank] = await Promise.all([getProfiles(), getProfile("new")]);
  if (!page.may_change || !blank) return;
  const lines = linesOf(page);
  const named = columnHeads(lines, words);
  const choices = lines.map(({ key }, n) => ({ key, head: named[n]! }));
  const chosen = asked === "all" ? choices.slice(0, mostColumns) : choices.filter(({ key }) => key === asked);
  if (!chosen.length) return;
  const read = async (line: Line): Promise<[SheetColumn["entries"], UsedThere]> => {
    if ("place" in line) return [[], await getUsed("new", [pickOf(line.place)])];
    const which = line.profile.id ?? "company";
    const [one, used] = await Promise.all([getProfile(which), getUsed(which)]);
    return [one?.profile?.entries ?? [], used];
  };
  const columns: SheetColumn[] = [];
  // A few at a time, so that one sheet doesn't take every connection to the database.
  for (let from = 0; from < chosen.length; from += 5)
    columns.push(
      ...(await Promise.all(
        chosen.slice(from, from + 5).map(async ({ key, head }) => {
          const [entries, used] = await read(lines.find((line) => line.key === key)!);
          return { key, head, entries, used };
        }),
      )),
    );
  return {
    ...{ key: asked, page, choices, categories: blank.categories },
    columns: columns.map(({ key, head }) => ({ key, head })),
    rows: sheetLines(columns, blank.categories),
  };
}

async function* each(rows: Cell[][]): AsyncGenerator<Cell[]> {
  yield* rows;
}
const words = (text: string): Cell => ({ words: text });
const answers = verdicts.map((verdict) => verdictWords[verdict]);

export function sheetFile({ key, columns, rows }: FilledSheet) {
  const isOne = key !== "all";
  return excelFile([
    {
      name: isOne ? columns[0]!.head : "Side by side",
      columns: [
        { head: heads[0], width: 34 },
        { head: heads[1], width: 44 },
        { head: heads[2], width: 18 },
        ...columns.map(({ head }) => ({ head: isOne ? question : head, width: isOne ? 20 : 24, answers })),
      ],
      rows: each(
        rows.map((row) => [
          words(nameInSheet(row)),
          words(row.what),
          row.minutes
            ? { words: duration(row.minutes), value: row.minutes / 1440, format: '[h]"h "mm"m"' }
            : words("Not used yet"),
          ...row.answers.map((answer) => words(answer ? verdictWords[answer] : "")),
        ]),
      ),
    },
    {
      name: "How to fill it",
      columns: [{ head: "How to fill it", width: 110 }],
      rows: each(
        [
          "Only the yellow part is for you. Each yellow cell has a list to pick from.",
          "Productive is work here. Neutral is neither, and counts for nothing. Unproductive is not work here.",
          "Leave a cell empty if you don't know yet. An empty cell never takes an answer away that DayDesk has.",
          "To add an app or a website, type its name in the first empty row and pick an answer beside it.",
          "Shopping, Social media and the other kinds of website answer for all websites of that kind at once. A website with an answer of its own goes first.",
          "Save the file and upload it on the same page. You see what was read before anything is saved.",
        ].map((line) => [words(line)]),
      ),
    },
    {
      name: keysTab,
      columns: [
        { head: "Name", width: 40 },
        { head: "What DayDesk calls it", width: 50 },
      ],
      rows: each([
        ...columns.map((column) => [words(isOne ? question : column.head), words(column.key)]),
        // A program whose name looks like an address.
        ...rows.filter(({ kind }) => kind === "app").map(({ name }) => [words(name), words("app")]),
      ]),
    },
  ]);
}
