import { redirect } from "next/navigation";
import { asPerson, run } from "@/lib/database/clients";
import { getMe } from "@/modules/me/data";
import { startPage } from "@/modules/sign-in/addresses";

export const instant = false;

/** Leads each person to the page they start on. A full page load is led there by the proxy already. */
export default async function Page() {
  const [inWork] = await Promise.all([run<boolean>(await asPerson(), "starts_in_work"), getMe()]);
  redirect(startPage(inWork));
}
