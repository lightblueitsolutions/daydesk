import type { AnyColumn } from "@/modules/reports/columns";

/** What a file with these columns says, row by row, with the heads first. */
export const wordsIn = (columns: AnyColumn[], rows: unknown[]) => [
  columns.map(({ head }) => head),
  ...rows.map((row) => columns.map(({ cell }) => cell(row).words)),
];
