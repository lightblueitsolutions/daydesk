import type { Metadata } from "next";
import { headers } from "next/headers";
import { dateIn } from "@/modules/activity/day";
import { connectorAddress } from "@/modules/ai/address";
import type { Allowed } from "@/modules/ai/abilities";
import { getActivity, getAiFigures, getMyAi } from "@/modules/ai/data";
import { MyAssistant } from "@/modules/ai/my-assistant";
import { getMe } from "@/modules/me/data";
import { getChoices } from "@/modules/reports/data";
import { firstPage } from "@/modules/sign-in/addresses";
import { getWorkMenu } from "@/modules/work/data";
import { NotFound } from "@/ui/not-found";

export const metadata: Metadata = { title: "AI Assistant" };
export const instant = false;

export default async function AssistantPage({ searchParams }: PageProps<"/me-ai">) {
  const me = await getMe();
  const mine = me.may_have_ai && (await getMyAi());
  if (!mine) return <NotFound home={firstPage} />;
  // An assistant that has ended since then can't be chosen any more.
  const { assistant } = await searchParams;
  const chosen = mine.connections.find(({ id }) => id === assistant)?.id;
  const [activity, figures, work, choices, sent] = await Promise.all([
    getActivity(false, { show: "all", connection: chosen }),
    getAiFigures(false),
    me.modules.work ? getWorkMenu() : null,
    me.rights.includes("reports.view") ? getChoices() : null,
    headers(),
  ]);
  const allowed: Allowed = {
    has: me.modules,
    rights: me.rights,
    works: !!work,
    sheets: figures.sees_sheets,
    changes: figures.may_change,
    reports: choices?.reports ?? [],
  };
  return (
    <MyAssistant
      isOn={mine.is_on}
      connections={mine.connections}
      link={connectorAddress(sent)}
      activity={activity}
      figures={figures}
      allowed={allowed}
      timeZone={me.time_zone}
      chosen={chosen}
      today={dateIn(me.time_zone)}
    />
  );
}
