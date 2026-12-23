import { redirect } from "next/navigation";
import { asPerson, run } from "@/lib/database/clients";
import { getMe } from "@/modules/me/data";
import { startPage } from "@/modules/sign-in/addresses";

export const instant = false;

/** Leads each person to the page they start on. A full page load is led there by the proxy already. */
export default async function Page() {
  const [startsAt] = await Promise.all([run<string | null>(await asPerson(), "starts_at"), getMe()]);
  redirect(startPage(startsAt));
}
