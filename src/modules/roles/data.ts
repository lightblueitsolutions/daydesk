import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import { getRolesTwoFactor, type RoleTwoFactor } from "@/modules/security/data";
import type { Base } from "./rights";

export type ApproverKind = "reporting_manager" | "super_admin" | "admin" | "manager" | "person";

export type Role = {
  id: string;
  name: string;
  base: Base;
  default_mode: "background" | "interactive";
  /** The role of the person who asks. */
  mine: boolean;
  rights: string[];
  /** The rights that this kind of role can be given. */
  can_have: string[];
  approver: { kind: ApproverKind; person_id: string | null; person: string | null } | null;
  people_count: number;
  /** The first of them, by name. */
  people: string[];
  twoFactor: RoleTwoFactor;
};

export async function getRoles(): Promise<Role[]> {
  const [roles, twoFactor] = await Promise.all([
    run<Omit<Role, "twoFactor">[]>(await asPerson(), "roles_list"),
    getRolesTwoFactor(),
  ]);
  return roles.flatMap((role) => {
    const signIn = twoFactor.find((one) => one.id === role.id);
    // A role added between the two questions shows up with the next look at the page.
    return signIn ? [{ ...role, twoFactor: signIn }] : [];
  });
}
