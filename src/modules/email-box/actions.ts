"use server";

import { redirect } from "next/navigation";
import { asPerson, run, sessionEnded } from "@/lib/database/clients";
import { firstPage } from "@/modules/sign-in/addresses";
import { failed, wayBack } from "@/modules/sign-in/server";
import type { FoundPeople } from "./chosen";

/** The company's own active users who have an email and fit what is typed. Nothing when they can't be read now. */
export async function findPeople(typed: string, chosen: string[]): Promise<FoundPeople | null> {
  try {
    return await run<FoundPeople>(await asPerson(), "email_people", { typed, chosen });
  } catch (error) {
    if (sessionEnded(error)) redirect(await wayBack(firstPage));
    failed(error, "");
    return null;
  }
}
