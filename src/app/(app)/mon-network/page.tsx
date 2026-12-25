import type { Metadata } from "next";
import { Suspense } from "react";
import { periodAsked, periodOf } from "@/modules/activity/period";
import { getMe } from "@/modules/me/data";
import { getConnections } from "@/modules/device-logs/data";
import type { Reader } from "@/modules/device-logs/list";
import { networkAddress, networkFilterOf, type NetworkAsked } from "@/modules/device-logs/logs";
import { Connections, NetworkHead } from "@/modules/device-logs/network";
import { readerOf } from "@/modules/device-logs/reader";
import { deviceNumber } from "@/modules/devices/number";
import { firstPage } from "@/modules/sign-in/addresses";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Network" };
export const instant = false;

type Asked = Partial<Record<"show" | "pc" | "device" | "period" | "from" | "to" | "page", string | string[]>>;

export default async function LogPage(props: { searchParams: Promise<Asked> }) {
  const [me, typed] = await Promise.all([getMe(), props.searchParams]);
  if (!me.rights.includes("monitoring.view")) return <NotFound home={firstPage} />;
  const reader = readerOf(me);
  const asked: NetworkAsked = {
    show: networkFilterOf(typed.show),
    // All that is kept, unless a period is asked for.
    period: typed.period || typed.from ? periodAsked(typed, reader.today) : periodOf("all", reader.today),
    // Links of before PCs became devices say "pc".
    device: [typed.device, typed.pc].flatMap((one) => (typeof one === "string" ? [deviceNumber(one)] : []))[0],
  };
  const page = pageOf(typed.page);
  return (
    <>
      <NetworkHead asked={asked} today={reader.today} />
      <Suspense key={networkAddress(asked, page)} fallback={<LoadingState />}>
        <List asked={asked} page={page} reader={reader} />
      </Suspense>
    </>
  );
}

const List = async (props: { asked: NetworkAsked; page: number; reader: Reader }) => (
  <Connections log={await getConnections(props.asked, props.page)} {...props} />
);
