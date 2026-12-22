import "server-only";

import { asPerson, read, run } from "@/lib/database/clients";

export type Team = {
  id: string;
  name: string;
  about: string | null;
  manager_id: string;
  manager: string;
  /** Members and the places they work in, as far as the person who asks can see them. */
  members: number;
  locations: string[];
};

/** Someone who can run a team or approve. */
export type Leader = { id: string; name: string; role: string };

export const getTeams = async () => run<Team[]>(await asPerson(), "teams_list");
export const getLeaders = async () => run<Leader[]>(await asPerson(), "leaders_list");

/** Whether a manager also sees the people who report to their own people. */
export const getReportingChain = async () =>
  (
    await read<{ reporting_chain: "whole" | "direct" }>(
      (await asPerson()).from("entities").select("reporting_chain").single(),
    )
  ).reporting_chain;
