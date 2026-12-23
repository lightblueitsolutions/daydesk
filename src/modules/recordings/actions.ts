"use server";

import { redirect } from "next/navigation";
import { asPerson, run, sessionEnded } from "@/lib/database/clients";
import { fileStoreIsSetUp, viewLink } from "@/lib/file-store/store";
import { wayBack } from "@/modules/sign-in/server";
import { recordingsPage } from "./clips";

/** A link to one clip, for 5 minutes. The opening is written to the audit trail. Nothing where there is no file store. */
export async function openClip(id: string): Promise<string | null> {
  if (!fileStoreIsSetUp()) return null;
  try {
    return viewLink(await run<string>(await asPerson(), "recording_open", { recording: id }));
  } catch (error) {
    if (sessionEnded(error)) redirect(await wayBack(recordingsPage));
    throw error;
  }
}
