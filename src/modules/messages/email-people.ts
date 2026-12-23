"use server";

import { asPerson, run } from "@/lib/database/clients";

export type FoundPerson = { id: string; name: string; email: string; title: string | null };

/** The company's own people who fit what was typed. Never anyone of another company. */
export async function findPeople(typed: string, without: string[]) {
  try {
    return await run<{ people: FoundPerson[]; more: number }>(await asPerson(), "email_people", { typed, without });
  } catch {
    return undefined;
  }
}
