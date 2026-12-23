import "server-only";

import { momentOf } from "@/lib/dates";
import type { Cell } from "@/lib/files/cell";
import { excelFile } from "@/lib/files/excel";
import { pdfFile } from "@/lib/files/pdf";
import { count } from "@/lib/formats";
import type { Words } from "@/modules/words/words";
import { columnsOf, inFile, type AnyColumn } from "./columns";
import { aboutReports, chosenWords, periodWords, type Answer, type Format, type ReportName } from "./reports";

/** As many rows are asked for at a time. */
export const atOnce = 10_000;

/** Something that goes into a file: what it is, whose, and its rows as they come. */
export type FileTable = {
  title: string;
  /** What was chosen, line by line. */
  lines: string[];
  columns: AnyColumn[];
  found: number;
  /** The first rows, which are there already, and how to get the rest. */
  first: unknown[];
  more?: (page: number) => Promise<unknown[]>;
};
export type Made = { company: string; timeZone: string; at?: Date };

const types: Record<Format, string> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
};
export const typeOf = (format: Format) => types[format];

async function* cellsOf({ columns, first, more, found }: FileTable): AsyncGenerator<Cell[]> {
  let rows = first;
  let given = 0;
  for (let page = 1; rows.length;) {
    for (const row of rows) yield columns.map((column) => column.cell(row));
    given += rows.length;
    if (!more || given >= found) return;
    rows = await more(++page);
  }
}
async function* each<T>(all: T[]) {
  yield* all;
}

/** The file, piece by piece. Both kinds have the same words in the same columns. */
export function fileOf(format: Format, table: FileTable, { company, timeZone, at = new Date() }: Made) {
  const made = `Made ${momentOf(at.toISOString(), timeZone)}`;
  const rows = count(table.found, "row");
  if (format === "pdf")
    return pdfFile({
      title: table.title,
      lines: [`${company} · ${rows}`, ...table.lines],
      columns: table.columns,
      rows: cellsOf(table),
      foot: `${company} · ${made}`,
    });
  const sample = table.first.slice(0, 200);
  const width = ({ head, cell }: AnyColumn) =>
    Math.min(60, Math.max(head.length + 4, ...sample.map((row) => cell(row).words.length + 2)));
  const about = [table.title, company, ...table.lines, rows, made];
  return excelFile([
    {
      name: table.title,
      columns: table.columns.map((column) => ({ head: column.head, width: width(column) })),
      rows: cellsOf(table),
    },
    {
      name: "About this file",
      columns: [{ head: "About this file", width: 60 }],
      rows: each(about.map((words) => [{ words }])),
    },
  ]);
}

/** A standard report, from its first page of `atOnce` rows. */
export const reportTable = (
  name: ReportName,
  first: Answer,
  words: Words,
  next: (page: number) => Promise<Answer>,
): FileTable => ({
  title: aboutReports(words)[name][0],
  lines: [periodWords(first), ...chosenWords(first, words)],
  columns: inFile(columnsOf(name, first, words)),
  found: first.found,
  first: first.rows,
  more: async (page) => (await next(page)).rows,
});

/** "attendance-2026-12-15-to-2026-12-21.xlsx". */
export const fileName = (name: string, days: { from: string; to: string }, format: Format) =>
  `${name}-${days.from === days.to ? days.to : `${days.from}-to-${days.to}`}.${format}`;
