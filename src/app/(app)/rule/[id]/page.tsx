import type { Metadata } from "next";
import { getUsers } from "@/modules/people/data";
import { getPlaces } from "@/modules/places/data";
import { getRule } from "@/modules/rules/data";
import { deviceChoices } from "@/modules/profiles/choices";
import { RuleEditor } from "@/modules/rules/editor";
import { rulesPage, startOf } from "@/modules/rules/rules";
import { openSettings } from "@/modules/settings/server";
import { getTeams } from "@/modules/teams/data";
import { Fresh } from "@/ui/fresh";
import { NotFound } from "@/ui/not-found";

export const metadata: Metadata = { title: "Rule" };
export const instant = false;

/** Opened as /rule-RL-01, or /rule-new for one that doesn't exist yet (next.config.ts). A profile leads to /rule-new?profile=its ID. */
export default async function RulePage({ params, searchParams }: PageProps<"/rule/[id]">) {
  const [{ id }, { profile }, me] = await Promise.all([params, searchParams, openSettings(rulesPage)]);
  const isNew = id.toLowerCase() === "new";
  const mayChange = me.may("rules.manage");
  const page = isNew && !mayChange ? undefined : await getRule(isNew ? undefined : id.toUpperCase());
  if (!page) return <NotFound home={rulesPage} />;
  // Only someone who may change it needs something to pick from.
  const [places, teams, users] = mayChange ? await Promise.all([getPlaces(), getTeams(), getUsers()]) : [[], [], []];
  const people = users.filter(({ status }) => status !== "deactivated");
  const named = page.profiles?.find((one) => one.id === profile);
  const start =
    isNew && (named || profile === "company")
      ? {
          type: "profile" as const,
          trigger: { ...startOf("profile", page.company.private_limit), profile: named?.id ?? "company" },
          profile_name: named?.name ?? null,
        }
      : undefined;
  return (
    <Fresh>
      <RuleEditor
        key={page.rule?.id}
        page={page}
        choices={{ places, teams, people, devices: deviceChoices(page.devices ?? []) }}
        start={start}
        timeZone={me.time_zone}
      />
    </Fresh>
  );
}
