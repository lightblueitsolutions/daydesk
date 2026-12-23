import type { Metadata } from "next";
import { getMyCompany } from "@/modules/company/mine";
import { getMessages } from "@/modules/messages/data";
import { OneMessage } from "@/modules/messages/one";
import { templatesBack } from "@/modules/messages/wording";
import { openSettings } from "@/modules/settings/server";
import { NotFound } from "@/ui/not-found";

export const metadata: Metadata = { title: "Message template" };
export const instant = false;

/** Opened as /tpl-task.assigned (next.config.ts). */
export default async function MessagePage({ params }: PageProps<"/tpl/[key]">) {
  const [{ key }] = await Promise.all([params, openSettings(templatesBack.href)]);
  const [page, company] = await Promise.all([getMessages(), getMyCompany()]);
  const settings = page.events.find((event) => event.key === key);
  if (!settings) return <NotFound home={templatesBack.href} />;
  return <OneMessage settings={settings} company={company.name} channels={page.channels} />;
}
