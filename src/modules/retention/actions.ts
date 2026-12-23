"use server";

import { change } from "@/modules/settings/server";
import type { SaveResult } from "@/ui/form";
import { retentionPage, type Effect, type Kind } from "./retention";

const refusals = {
  "invalid: months": { problem: "Couldn't save. This period can't be chosen." },
};

/** How much a shorter period would delete tonight. */
export const askEffect = async (kind: Kind, months: number) =>
  change<Effect>(
    retentionPage,
    "retention_effect",
    { kind, months },
    refusals,
    "Couldn't work out what would go. Try again.",
    60,
  );

/** Saves a longer period at once, and a shorter one only with DELETE typed. */
export async function saveRetention(kind: Kind, months: number, typed?: string): Promise<SaveResult> {
  if (typed !== undefined && typed.trim() !== "DELETE")
    return { ok: false, fields: { typed: "Type DELETE in capitals." } };
  return change(
    retentionPage,
    "retention_set",
    { kind, months, confirmed: typed !== undefined },
    {
      ...refusals,
      not_confirmed: { problem: "This period is shorter than the one that is set now. Reload the page." },
    },
  );
}
