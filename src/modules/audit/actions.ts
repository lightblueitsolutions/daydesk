"use server";

import { redirect } from "next/navigation";
import { sessionEnded } from "@/lib/database/clients";
import { getMe } from "@/modules/me/data";
import { failed, wayBack } from "@/modules/sign-in/server";
import { getEntries } from "./data";
import { onePage, type AuditKind, type EntryRow } from "./entry";

export async function moreEntries(kind: AuditKind, after?: string): Promise<EntryRow[] | { problem: string }> {
  try {
    const me = await getMe();
    return await getEntries(kind, me.time_zone, onePage + 1, after);
  } catch (error) {
    if (sessionEnded(error)) redirect(await wayBack("/set-audit"));
    return { problem: failed(error, "Couldn't load the entries. Try again.").problem! };
  }
}
