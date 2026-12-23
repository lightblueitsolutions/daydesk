import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import type { Shift } from "@/modules/shifts/shifts";

export type Team = {
  id: string;
  name: string;
  about: string | null;
  manager_id: string;
  manager: string;
  /** Members and the places they work in, as far as the person who asks can see them. */
  members: number;
  locations: string[];
  /** Nothing for a role that doesn't see them. */
  shifts: Shift[] | null;
};

/** Someone who can run a team or approve. */
export type Leader = { id: string; name: string; role: string };

export const getTeams = async () => run<Team[]>(await asPerson(), "teams_list");
export const getLeaders = async () => run<Leader[]>(await asPerson(), "leaders_list");
