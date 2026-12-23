import "server-only";

import { momentOf } from "@/lib/dates";
import type { Cell } from "@/lib/files/cell";
import { excelFile } from "@/lib/files/excel";
import { pdfFile } from "@/lib/files/pdf";
import { count } from "@/lib/formats";
import type { Words } from "@/modules/words/words";
import { columnsOf, inFile, type AnyColumn } from "./columns";
import { partAfterPart, type GetRows } from "./parts";
import { aboutReports, chosenWords, periodWords, type Answer, type Format, type ReportName } from "./reports";

/** Something that goes into a file: what it is, whose, and its rows as they come. */
export type FileTable = {
  title: string;
  /** What was chosen, line by line. */
  lines: string[];
  columns: AnyColumn[];
  /** How many there were when the file was begun. */
  found: number;
  /** Some of the first rows, to see how wide the columns must be. */
  sample: unknown[];
  rows: AsyncIterable<unknown>;
};
export type Made = { company: string; timeZone: string; at?: Date };

const types: Record<Format, string> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
};
export const typeOf = (format: Format) => types[format];

/** The rows of a list with a page of its own, 50 at a time. A few pages are asked for at once. */
export async function* pageAfterPage(first: unknown[], found: number, get: (page: number) => Promise<unknown[]>) {
  yield* first;
  const last = Math.ceil(found / Math.max(1, first.length));
  for (let page = 2; page <= last; page += 5) {
    const some = Array.from({ length: Math.min(5, last - page + 1) }, (_, more) => get(page + more));
    for (const rows of await Promise.all(some)) yield* rows;
  }
}
export async function* each<T>(all: Iterable<T>) {
  yield* all;
}

/** The file, piece by piece. Both kinds have the same words in the same columns. */
export function fileOf(format: Format, table: FileTable, { company, timeZone, at = new Date() }: Made) {
  let given = 0;
  async function* cells(): AsyncGenerator<Cell[]> {
    for await (const row of table.rows) {
      given++;
      yield table.columns.map((column) => column.cell(row));
    }
  }
  /** After the rows, when it is known how many there were. */
  async function* about(): AsyncGenerator<Cell[]> {
    for (const words of [table.title, company, ...table.lines, count(given, "row"), made]) yield [{ words }];
  }
  const made = `Made ${momentOf(at.toISOString(), timeZone)}`;
  if (format === "pdf")
    return pdfFile({
      title: table.title,
      lines: [`${company} · ${count(table.found, "row")}`, ...table.lines],
      columns: table.columns,
      rows: cells(),
      foot: `${company} · ${made}`,
    });
  const sample = table.sample.slice(0, 200);
  const width = ({ head, cell }: AnyColumn) =>
    Math.min(60, Math.max(head.length + 4, ...sample.map((row) => cell(row).words.length + 2)));
  return excelFile([
    {
      name: table.title,
      columns: table.columns.map((column) => ({ head: column.head, width: width(column) })),
      rows: cells(),
    },
    {
      name: "About this file",
      columns: [{ head: "About this file", width: 60 }],
      rows: about(),
    },
  ]);
}

/** A standard report. `first` says what it has, with some of its rows, and `get` gives a page of some of its days. */
export const reportTable = (name: ReportName, first: Answer, words: Words, get: GetRows): FileTable => ({
  title: aboutReports(words)[name][0],
  lines: [periodWords(first), ...chosenWords(first, words)],
  columns: inFile(columnsOf(name, first, words)),
  found: first.found,
  sample: first.rows,
  rows: partAfterPart(name, first, get),
});

/** "attendance-2026-12-15-to-2026-12-21.xlsx". */
export const fileName = (name: string, days: { from: string; to: string }, format: Format) =>
  `${name}-${days.from === days.to ? days.to : `${days.from}-to-${days.to}`}.${format}`;
