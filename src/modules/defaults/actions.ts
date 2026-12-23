"use server";

import { change } from "@/modules/settings/server";
import type { SaveResult } from "@/ui/form";
import type { Defaults } from "./defaults";

/** Saves the choices that changed. */
export async function saveDefaults(changes: Partial<Defaults>): Promise<SaveResult> {
  return change(
    "/set-company",
    "defaults_save",
    { changes },
    {
      "invalid: idle_after": { problem: "Couldn't save. Idle after can be 1 to 60 minutes." },
      "invalid: private_limit": { problem: "Couldn't save. The limit can be 10 to 240 minutes." },
      "invalid: timer_safety": { problem: "Couldn't save. The safety stop can be 1 to 24 hours." },
      "invalid: check_long": { problem: "Couldn't save. The long limit can be 1 to 120 minutes." },
      "invalid: check_short": { problem: "Couldn't save. The short limit can be 1 to 60 minutes." },
    },
  );
}
