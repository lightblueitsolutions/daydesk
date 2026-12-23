import type { Metadata } from "next";
import { headers } from "next/headers";
import { dateIn } from "@/modules/activity/day";
import { connectorAddress } from "@/modules/ai/address";
import { getActivity, getMyAi } from "@/modules/ai/data";
import { MyAssistant } from "@/modules/ai/my-assistant";
import { getMe } from "@/modules/me/data";
import { firstPage } from "@/modules/sign-in/addresses";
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
  const [activity, sent] = await Promise.all([getActivity(false, { show: "all", connection: chosen }), headers()]);
  return (
    <MyAssistant
      isOn={mine.is_on}
      connections={mine.connections}
      link={connectorAddress(sent)}
      activity={activity}
      timeZone={me.time_zone}
      chosen={chosen}
      today={dateIn(me.time_zone)}
    />
  );
}
