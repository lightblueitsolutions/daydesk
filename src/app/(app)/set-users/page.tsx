import type { Metadata } from "next";
import { serverKey } from "@/lib/database/keys";
import { getGivenRoles, getUsers } from "@/modules/people/data";
import { Users } from "@/modules/people/list";
import { getPlaces } from "@/modules/places/data";
import { openSettings } from "@/modules/settings/server";
import { getSubscription, maySeeSubscription } from "@/modules/subscription/data";
import { getTeams } from "@/modules/teams/data";

export const metadata: Metadata = { title: "User Master" };
export const instant = false;

export default async function UsersPage() {
  const me = await openSettings("/set-users");
  const mayChange = me.may("masters.manage");
  const [users, places, teams, roles, plan] = await Promise.all([
    getUsers(),
    getPlaces(),
    getTeams(),
    mayChange ? getGivenRoles() : [],
    maySeeSubscription(me.rights) ? getSubscription() : null,
  ]);
  return (
    <Users
      users={users}
      seats={plan && { used: plan.work_used, paid: plan.work_seats }}
      choices={{ places, teams, roles }}
      reader={{
        mayChange,
        isSuperAdmin: me.super_admin,
        maySwitchCheck: me.may("checks.switch"),
        mayChooseProfile: me.may("profiles.manage"),
        maySetPassword: Boolean(serverKey()),
        timeZone: me.time_zone,
      }}
    />
  );
}
