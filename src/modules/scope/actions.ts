"use server";

import { asPerson, run } from "@/lib/database/clients";
import { itemsToSend, type ScopeItem, type ScopePreview } from "./scope";

/** Whom a scope covers now, or whom of them is monitored. Nothing is saved. */
export async function previewScope(items: ScopeItem[], only_monitored = false): Promise<ScopePreview | undefined> {
  try {
    return await run<ScopePreview>(await asPerson(), "scope_preview", {
      items: itemsToSend(items),
      only_monitored,
    });
  } catch {
    // Saving checks again, so a failure here only means that there is no number to show.
    return undefined;
  }
}
