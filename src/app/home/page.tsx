import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { asPerson, run } from "@/lib/database/clients";
import { siteHost } from "@/lib/database/visitor";
import { getMe } from "@/modules/me/data";
import { lastSiteCookie, startsAt } from "@/modules/sign-in/addresses";

export const instant = false;

/** Leads each person to the page they start on. A full page load is led there by the proxy already. */
export default async function Page() {
  const [person, host, jar] = await Promise.all([asPerson(), siteHost(), cookies()]);
  // Everyone may open their profile, so nobody is kept out when the answer doesn't come.
  const ask = (name: string) => run(person, name).catch(() => null);
  const [page] = await Promise.all([startsAt(ask, host, jar.get(lastSiteCookie)?.value), getMe()]);
  redirect(page);
}
