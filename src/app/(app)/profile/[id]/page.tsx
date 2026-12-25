import type { Metadata } from "next";
import { getUsers } from "@/modules/people/data";
import { getPlaces } from "@/modules/places/data";
import { deviceChoices } from "@/modules/profiles/choices";
import { getProfile, getProfiles } from "@/modules/profiles/data";
import { ProfileEditor } from "@/modules/profiles/editor";
import { profilesPage } from "@/modules/profiles/list";
import { openSettings } from "@/modules/settings/server";
import { getTeams } from "@/modules/teams/data";
import { Fresh } from "@/ui/fresh";
import { NotFound } from "@/ui/not-found";

export const metadata: Metadata = { title: "Productivity profile" };
export const instant = false;

/** Opened as /profile-<its ID>, /profile-company for the company's own list, or /profile-new for one that doesn't exist
 * yet (next.config.ts). */
export default async function ProfilePage({ params }: PageProps<"/profile/[id]">) {
  const [{ id }, me] = await Promise.all([params, openSettings(profilesPage)]);
  const which = id.toLowerCase();
  const mayChange = me.may("profiles.manage");
  const page = which === "new" && !mayChange ? null : await getProfile(which);
  if (!page) return <NotFound home={profilesPage} />;
  // Only someone who may change it needs something to pick from.
  const [places, teams, users, lists] = mayChange
    ? await Promise.all([getPlaces(), getTeams(), me.may("masters.view") ? getUsers() : [], getProfiles()])
    : [[], [], [], undefined];
  const { profile } = page;
  return (
    <Fresh>
      <ProfileEditor
        key={which}
        page={page}
        timeZone={me.time_zone}
        rules={me.may("rules.manage") ? "make" : me.may("rules.view") ? "see" : "none"}
        choices={{
          ...{ places, teams },
          people: users.filter(({ status }) => status !== "deactivated"),
          devices: deviceChoices(page.devices),
        }}
        others={(lists?.profiles ?? [])
          .filter((one) => !profile || one.id !== profile.id)
          .map(({ id, name }) => ({ id, name }))}
      />
    </Fresh>
  );
}
