import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import { getRolesTwoFactor, type RoleTwoFactor } from "@/modules/security/data";
import { getAiSettings } from "@/modules/ai/data";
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
  /** People with this role may connect an AI assistant. */
  ai: boolean;
};

export async function getRoles(): Promise<Role[]> {
  const [roles, twoFactor, ai] = await Promise.all([
    run<Omit<Role, "twoFactor" | "ai">[]>(await asPerson(), "roles_list"),
    getRolesTwoFactor(),
    getAiSettings(),
  ]);
  return roles.flatMap((role) => {
    const signIn = twoFactor.find((one) => one.id === role.id);
    // A role added between the two questions shows up with the next look at the page.
    const assistants = ai.roles.find((one) => one.id === role.id);
    return signIn && assistants ? [{ ...role, twoFactor: signIn, ai: assistants.allowed }] : [];
  });
}
