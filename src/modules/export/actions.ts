"use server";

import { randomUUID } from "node:crypto";
import { change } from "@/modules/settings/server";
import type { SaveResult } from "@/ui/form";
import { exportPage } from "./export";

/** Begins an export of everything that the company has. The scheduler makes it. */
export const startExport = async (): Promise<SaveResult> =>
  change(
    exportPage,
    "export_start",
    { id: randomUUID() },
    {
      already_running: { problem: "An export is already running. You get an email when it is ready." },
      too_many: { problem: "Three exports were started within a day. Try again tomorrow." },
    },
    "Couldn't start the export. Try again.",
  );
