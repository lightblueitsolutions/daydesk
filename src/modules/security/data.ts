import "server-only";

import { asPerson, read, run } from "@/lib/database/clients";

export type RoleTwoFactor = {
  id: string;
  name: string;
  base: string;
  two_factor: "off" | "optional" | "mandatory";
  two_factor_app: boolean;
  two_factor_email: boolean;
  two_factor_may_turn_off: boolean;
  /** Days that a computer is remembered. 0 asks for a code every time. */
  remember_days: number;
  /** How many active people sign in with this role, and how many of them have set two-factor up. */
  people: number;
  set_up: number;
  sensitive: boolean;
};

export type SignInRules = {
  wrong_password_email: boolean;
  sign_out_after_hours: number;
  sign_out_at: string | null;
};

const order = ["super_admin", "admin", "manager", "employee", "view_only"];

export async function getRolesTwoFactor() {
  const person = await asPerson();
  const [roles, counts] = await Promise.all([
    read<Omit<RoleTwoFactor, "people" | "set_up" | "sensitive">[]>(
      person
        .from("roles")
        .select("id, name, base, two_factor, two_factor_app, two_factor_email, two_factor_may_turn_off, remember_days")
        .order("name"),
    ),
    run<(Pick<RoleTwoFactor, "people" | "set_up" | "sensitive"> & { role_id: string })[]>(
      person,
      "role_two_factor_counts",
    ),
  ]);
  const place = (role: { base: string }) => order.indexOf(role.base);
  return roles
    .map((role) => ({ ...role, ...counts.find((count) => count.role_id === role.id)! }))
    .sort((one, other) => place(one) - place(other));
}

export const getSignInRules = async () =>
  read<SignInRules>(
    (await asPerson()).from("entities").select("wrong_password_email, sign_out_after_hours, sign_out_at").single(),
  );
