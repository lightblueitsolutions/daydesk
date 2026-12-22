import "server-only";

import { redirect } from "next/navigation";
import { cache } from "react";
import { asPerson, run } from "@/lib/database/clients";
import { askedPage } from "@/lib/database/visitor";
import { signInPage } from "@/modules/sign-in/addresses";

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
  reports_to: string | null;
  location: string;
  area: string;
  time_zone: string;
  company: string;
  org_id: string;
  rights: string[];
};

/** Who is signed in, asked once for a whole page. */
export const getMe = cache(async () => {
  const me = await run<Me | null>(await asPerson(), "me");
  if (!me) redirect(signInPage({ say: "ended", next: await askedPage() }));
  return me;
});
