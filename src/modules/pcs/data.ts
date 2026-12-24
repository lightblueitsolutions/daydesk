import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import { databaseNames } from "@/lib/database/names";
import { startOfDay, whenOf, type Choices, type Filter, type PcHistory, type PcPage, type PcsPage } from "./pc";

/** The PCs the signed-in person may see, 50 at a time: new ones without a place first, then by location. */
export const getPcs = async (show: Filter, page: number) => run<PcsPage>(await asPerson(), "pcs_page", { show, page });

/** One PC by its number. Nothing when the person may not see it. */
export async function getPc(number: string, timeZone: string) {
  const person = await asPerson();
  const when = whenOf(new Date().toISOString(), timeZone);
  const pc = await run<PcPage | null>(person, "pc_page", { pc_number: number, today: startOfDay(when).toISOString() });
  return pc && { pc, when };
}

/** Who had a PC and when. Nothing when the person may not see it. */
export const getPcHistory = async (number: string) =>
  run<PcHistory | null>(await asPerson(), "pc_history", { pc_number: number });

/** The people and areas that a PC can be given, for someone who may set PCs up. */
export const getChoices = async () => run<Choices>(await asPerson(), "pc_choices");

/** How many PCs need someone to set them up or find them a seat, for the menu. */
export async function countPcsToSettle() {
  const person = await asPerson();
  // Without an answer the menu shows no number. A page that needs the PCs says so itself.
  const { count } = await person
    .from((await databaseNames()) === "new" ? "devices" : "pcs")
    .select("id", { count: "exact", head: true })
    .neq("seat_state", "ok")
    .is("removed_at", null);
  return count ?? 0;
}
