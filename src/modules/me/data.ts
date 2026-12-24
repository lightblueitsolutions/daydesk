import "server-only";

import { redirect } from "next/navigation";
import { cache } from "react";
import { asPerson, run } from "@/lib/database/clients";
import { askedPage } from "@/lib/database/visitor";
import { wayBack } from "@/modules/sign-in/server";
import type { Modules } from "./modules";

export type Me = {
  id: string;
  user_number: string;
  name: string;
  shown_as: string;
  employee_id: string | null;
  username: string;
  email: string;
  mobile: string | null;
  role: string;
  super_admin: boolean;
  reports_to: string | null;
  location: string;
  area: string;
  time_zone: string;
  company: string;
  org_id: string;
  /** What their role allows, without what belongs to a module that the company hasn't bought. */
  rights: string[];
  modules: Modules;
  /** Their role looks after others. */
  oversees: boolean;
  /** When two-factor starts, for someone who still has to set it up. */
  two_factor_by: string | null;
  /** They give or get Super Admin, and it isn't finished yet. */
  handover: boolean;
  no_backup_codes: boolean;
  /** They have a page about their own day. */
  my_day: boolean;
  /** Their role lets them connect an AI assistant. */
  may_have_ai: boolean;
};

/** Who is signed in, asked once for a whole page. */
export const getMe = cache(async () => {
  const me = await run<Me | null>(await asPerson(), "me");
  if (!me) redirect(await wayBack(await askedPage()));
  return me;
});
