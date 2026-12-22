import "server-only";

import { asPerson, run } from "@/lib/database/clients";

export type Session = {
  id: string;
  name: string;
  device: string;
  browser: string;
  place: string;
  ip: string | null;
  signed_in_at: string;
  last_active_at: string;
  is_this_one: boolean;
};

/** The sessions that are open, the one used last first. At most 200, so everyone's list has a search. */
export const mySessions = async () =>
  run<Session[]>(await asPerson(), "sessions_list", { everyone: false, search: "" });
export const everyonesSessions = async (search: string) =>
  run<Session[]>(await asPerson(), "sessions_list", { everyone: true, search });
