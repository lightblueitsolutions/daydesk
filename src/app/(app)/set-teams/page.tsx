import type { Metadata } from "next";
import { getMyCompany } from "@/modules/company/mine";
import { openSettings } from "@/modules/settings/server";
import { getLeaders, getTeams } from "@/modules/teams/data";
import { Teams } from "@/modules/teams/panel";

export const metadata: Metadata = { title: "Teams" }; // words-ok: menu label
export const instant = false;

export default async function TeamsPage() {
  const me = await openSettings("/set-teams");
  const [teams, company, leaders] = await Promise.all([
    getTeams(),
    getMyCompany(),
    me.may("masters.manage") ? getLeaders() : undefined,
  ]);
  return <Teams teams={teams} chain={company.reporting_chain} leaders={leaders} />;
}
