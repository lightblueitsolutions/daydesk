import type { Metadata } from "next";
import { serverKey } from "@/lib/database/keys";
import { getGivenRoles, getUsers } from "@/modules/people/data";
import { Users } from "@/modules/people/list";
import { getPlaces } from "@/modules/places/data";
import { openSettings } from "@/modules/settings/server";
import { getTeams } from "@/modules/teams/data";

export const metadata: Metadata = { title: "User Master" };
export const instant = false;

export default async function UsersPage() {
  const me = await openSettings("/set-users");
  const mayChange = me.may("masters.manage");
  const [users, places, teams, roles] = await Promise.all([
    getUsers(),
    getPlaces(),
    getTeams(),
    mayChange ? getGivenRoles() : [],
  ]);
  return (
    <Users
      users={users}
      choices={{ places, teams, roles }}
      reader={{
        mayChange,
        isSuperAdmin: me.super_admin,
        maySwitchCheck: me.may("checks.switch"),
        maySetPassword: Boolean(serverKey()),
        timeZone: me.time_zone,
      }}
    />
  );
}
