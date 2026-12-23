import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import type { People, PersonDay, Typed } from "./day";
import type { Period } from "./period";

/** Everyone who is monitored and whom the signed-in person may see, 50 at a time. `find` is a part of a name. */
export const getPeople = async (day: string, find: string, page: number) =>
  run<People>(await asPerson(), "people_day", { on_day: day, find, page });

/** One person's day by their User ID. Nothing when the signed-in person may not see them. */
export const getPersonDay = async (number: string, day: string) =>
  run<PersonDay | null>(await asPerson(), "person_day", { who: number, on_day: day });

/** What everyone whom the signed-in person may see typed and clicked over a period, 50 people at a time. */
export const getTyped = async ({ from, to }: Period, page: number) =>
  run<Typed>(await asPerson(), "typing_period", { from_day: from, to_day: to, page });
