import type { Metadata } from "next";
import { getUsers } from "@/modules/people/data";
import { getPlaces } from "@/modules/places/data";
import { deviceChoices } from "@/modules/profiles/choices";
import { getCovers, getProfile, getUsed } from "@/modules/profiles/data";
import { ProfileEditor } from "@/modules/profiles/editor";
import { picksOn, pickOf, profilesPage } from "@/modules/profiles/list";
import { openSettings } from "@/modules/settings/server";
import { getTeams } from "@/modules/teams/data";
import { Fresh } from "@/ui/fresh";
import { NotFound } from "@/ui/not-found";

export const metadata: Metadata = { title: "Productivity profile" };
export const instant = false;

/** Opened as /profile-<its ID>, /profile-company for the whole company's answers, or /profile-new for one that doesn't exist yet
 * (next.config.ts). A counter or a team without a profile leads to /profile-new?for=area:<its ID>. */
export default async function ProfilePage({ params, searchParams }: PageProps<"/profile/[id]">) {
  const [{ id }, asked, me] = await Promise.all([params, searchParams, openSettings(profilesPage)]);
  const which = id.toLowerCase();
  const mayChange = me.may("profiles.manage");
  const page = which === "new" && !mayChange ? null : await getProfile(which);
  if (!page) return <NotFound home={profilesPage} />;
  const isNew = which === "new";
  const place = isNew ? page.places?.find((one) => `${one.kind}:${one.id}` === asked.for) : undefined;
  const start = place && [pickOf(place)];
  const scope = page.profile?.scope ?? start ?? [];
  const isForSome = picksOn(scope, "include").length > 0;
  // Only someone who may change it needs something to pick from.
  const [used, covers, places, teams, users] = await Promise.all([
    isNew && !start ? undefined : getUsed(which, start),
    mayChange && isForSome ? getCovers(scope) : undefined,
    mayChange ? getPlaces() : [],
    mayChange ? getTeams() : [],
    mayChange && me.may("masters.view") ? getUsers() : [],
  ]);
  return (
    <Fresh>
      <ProfileEditor
        key={`${which} ${String(asked.for)}`}
        page={page}
        start={start}
        used={used}
        covers={covers}
        timeZone={me.time_zone}
        me={me.id}
        rules={me.may("rules.manage") ? "make" : me.may("rules.view") ? "see" : "none"}
        choices={{
          ...{ places, teams },
          people: users.filter(({ status }) => status !== "deactivated"),
          devices: deviceChoices(page.devices),
        }}
      />
    </Fresh>
  );
}
