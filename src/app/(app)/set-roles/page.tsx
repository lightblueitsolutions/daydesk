import type { Metadata } from "next";
import { getRoles } from "@/modules/roles/data";
import { RoleMaster } from "@/modules/roles/panels";
import { openSettings } from "@/modules/settings/server";
import { getLeaders } from "@/modules/teams/data";

export const metadata: Metadata = { title: "Role Master" };
export const instant = false;

export default async function RolesPage() {
  const me = await openSettings("/set-roles");
  const [roles, leaders] = await Promise.all([getRoles(), me.may("roles.manage") ? getLeaders() : undefined]);
  return <RoleMaster roles={roles} held={me.rights} superAdmin={me.super_admin} leaders={leaders} />;
}
