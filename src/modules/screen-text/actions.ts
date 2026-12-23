"use server";

import { redirect } from "next/navigation";
import { asPerson, run, sessionEnded } from "@/lib/database/clients";
import { wayBack } from "@/modules/sign-in/server";
import { screenTextPage, type Hit, type ScreenText } from "./found";

/** All the text of one screenshot or clip. Nothing for one that the person may not see. */
export async function readText(kind: Hit["kind"], id: string): Promise<ScreenText | null> {
  try {
    return await run<ScreenText | null>(await asPerson(), "screen_text_of", { kind, id });
  } catch (error) {
    if (sessionEnded(error)) redirect(await wayBack(screenTextPage));
    throw error;
  }
}
