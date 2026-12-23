import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import { getWords } from "@/modules/company/mine";
import { entryRow, type AuditEntry, type AuditKind } from "./entry";

/** The newest entries, or the ones after an entry that is shown already. */
export async function getEntries(kind: AuditKind, timeZone: string, most: number, after?: string) {
  const [entries, words] = await Promise.all([
    run<AuditEntry[]>(await asPerson(), "audit_list", { kind, after_entry: after ?? null, most }),
    getWords(),
  ]);
  return entries.map((entry) => entryRow(entry, words, timeZone));
}

/** Written down before the file leaves. */
export const noteDownload = async (kind: AuditKind) => run(await asPerson(), "audit_download", { kind });
