import type { Metadata } from "next";
import { openSettings } from "@/modules/settings/server";
import { getLeaders, getReportingChain, getTeams } from "@/modules/teams/data";
import { Teams } from "@/modules/teams/panel";

export const metadata: Metadata = { title: "Teams" }; // words-ok: menu label
export const instant = false;

export default async function TeamsPage() {
  const me = await openSettings("/set-teams");
  const [teams, chain, leaders] = await Promise.all([
    getTeams(),
    getReportingChain(),
    me.may("masters.manage") ? getLeaders() : undefined,
  ]);
  return <Teams teams={teams} chain={chain} leaders={leaders} />;
}
