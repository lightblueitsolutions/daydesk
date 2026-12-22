import "server-only";

import { asPerson, read, run } from "@/lib/database/clients";

export type Handover = {
  from: string;
  to: string;
  next_role: string;
  i_am: "from" | "to";
  i_confirmed: boolean;
  they_confirmed: boolean;
  expires_at: string;
};
export type Choice = { value: string; label: string };

/** The hand-over that this person is part of, if one is going on. */
export const getHandover = async () => run<Handover | null>(await asPerson(), "handover_now");

/** Who can take Super Admin over, and which role its owner can take instead. */
export async function getHandoverChoices() {
  const person = await asPerson();
  const [people, roles] = await Promise.all([
    read<{ id: string; first_name: string; last_name: string; role: { name: string } }[]>(
      person
        .from("users")
        .select("id, first_name, last_name, role:roles!inner(name, base), user_logins!inner(auth_user_id)")
        .eq("status", "active")
        .neq("role.base", "super_admin")
        .not("user_logins.auth_user_id", "is", null)
        .order("first_name")
        .order("last_name"),
    ),
    read<{ id: string; name: string; base: string }[]>(
      person.from("roles").select("id, name, base").neq("base", "super_admin").order("name"),
    ),
  ]);
  // Most owners stay on as an Admin, so that comes first.
  const admins = (role: { base: string }) => Number(role.base === "admin");
  return {
    people: people.map(({ id, first_name, last_name, role }): Choice => ({
      value: id,
      label: `${`${first_name} ${last_name}`.trim()} · ${role.name}`,
    })),
    roles: roles
      .sort((one, other) => admins(other) - admins(one))
      .map(({ id, name }): Choice => ({ value: id, label: name })),
  };
}
