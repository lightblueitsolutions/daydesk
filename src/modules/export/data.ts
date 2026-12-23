import "server-only";

import { asPerson, DatabaseRefusal, run } from "@/lib/database/clients";
import type { ExportPage } from "./export";

/** The export that runs and the one that is ready. Only a Super Admin gets an answer. */
export const getExport = async () => run<ExportPage>(await asPerson(), "export_page");

/** About how many bytes an export will have. Null when adding them up takes too long. */
export async function getExportSize() {
  try {
    return await run<number>(await asPerson(), "export_size");
  } catch (error) {
    if (error instanceof DatabaseRefusal && (error.code.includes("timeout") || error.status === 0)) return null;
    throw error;
  }
}

export const openPart = async (job: string, part: number) =>
  run<{ path: string; part: number; made_on: string; short_name: string } | null>(
    await asPerson(),
    "export_part_open",
    {
      job,
      part,
    },
  );
