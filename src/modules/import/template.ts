import "server-only";

import type { Cell } from "@/lib/files/cell";
import { excelFile } from "@/lib/files/excel";
import type { AboutKind } from "./kinds";

async function* lines(all: string[][]): AsyncGenerator<Cell[]> {
  for (const line of all) yield line.map((words) => ({ words }));
}

/** An empty sheet with the heads that an import looks for, and a second one that explains each of them. */
export const templateFile = ({ title, columns }: AboutKind) =>
  excelFile([
    {
      name: title,
      columns: columns.map(({ head, example }) => ({ head, width: Math.max(head.length, example.length) + 4 })),
      rows: lines([]),
    },
    {
      name: "How to fill it",
      columns: [
        { head: "Column", width: 22 },
        { head: "Needed", width: 10 },
        { head: "What goes in it", width: 90 },
        { head: "Example", width: 28 },
      ],
      rows: lines(columns.map(({ head, needed, about, example }) => [head, needed ? "Yes" : "", about, example])),
    },
  ]);
