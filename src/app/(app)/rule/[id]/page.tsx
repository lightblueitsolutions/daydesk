import type { Metadata } from "next";
import { getUsers } from "@/modules/people/data";
import { getPlaces } from "@/modules/places/data";
import { getRule } from "@/modules/rules/data";
import { RuleEditor } from "@/modules/rules/editor";
import { rulesPage } from "@/modules/rules/rules";
import { openSettings } from "@/modules/settings/server";
import { getTeams } from "@/modules/teams/data";
import { Fresh } from "@/ui/fresh";
import { NotFound } from "@/ui/not-found";

export const metadata: Metadata = { title: "Rule" };
export const instant = false;

/** Opened as /rule-RL-01, or /rule-new for one that doesn't exist yet (next.config.ts). */
export default async function RulePage({ params }: PageProps<"/rule/[id]">) {
  const [{ id }, me] = await Promise.all([params, openSettings(rulesPage)]);
  const isNew = id.toLowerCase() === "new";
  const mayChange = me.may("rules.manage");
  const page = isNew && !mayChange ? undefined : await getRule(isNew ? undefined : id.toUpperCase());
  if (!page) return <NotFound home={rulesPage} />;
  // Only someone who may change it needs something to pick from.
  const [places, teams, users] = mayChange ? await Promise.all([getPlaces(), getTeams(), getUsers()]) : [[], [], []];
  const people = users.filter(({ status }) => status !== "deactivated");
  return (
    <Fresh>
      <RuleEditor key={page.rule?.id} page={page} choices={{ places, teams, people }} />
    </Fresh>
  );
}
