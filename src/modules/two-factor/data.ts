import "server-only";

import { redirect } from "next/navigation";
import { asPerson, run } from "@/lib/database/clients";
import { wayBack } from "@/modules/sign-in/server";

export type TwoFactor = {
  /** The number of this sign-in. The server names it when it asks about a second step. */
  session: string;
  user_id: string;
  second_step: "code" | "set_up" | null;
  first_step: "password" | "email_code";
  choice: "off" | "optional" | "mandatory";
  app: boolean;
  email: boolean;
  method: "app" | "email" | null;
  may_set_up: boolean;
  may_turn_off: boolean;
  remember_days: number;
  /** A code was entered in the last 5 minutes. */
  fresh: boolean;
  /** How many are left. Only Super Admins have them. */
  backup_codes: number | null;
  username: string;
  address: string;
};

/** The two-factor of the person who is signed in. It answers before the second step is done too. */
export async function getTwoFactor(next?: string) {
  const mine = await run<TwoFactor | null>(await asPerson(), "my_two_factor");
  if (!mine) redirect(await wayBack(next));
  return mine;
}
