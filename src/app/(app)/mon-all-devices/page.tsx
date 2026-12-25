import type { Metadata } from "next";
import { Suspense, type ComponentProps } from "react";
import { getMe } from "@/modules/me/data";
import { getDevices } from "@/modules/devices/data";
import { AllDevicesHead } from "@/modules/devices/head";
import { DeviceList } from "@/modules/devices/list";
import { filterOf, mayDownload, mayOpenDevices, whenOf } from "@/modules/devices/device";
import { firstPage } from "@/modules/sign-in/addresses";
import { getSubscription, maySeeSubscription } from "@/modules/subscription/data";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "All Devices" };
export const instant = false;

type Props = { searchParams: Promise<Partial<Record<"show" | "page", string | string[]>>> };

export default async function AllDevicesPage({ searchParams }: Props) {
  const [me, asked] = await Promise.all([getMe(), searchParams]);
  if (!mayOpenDevices(me.rights)) return <NotFound home={firstPage} />;
  const subscription = maySeeSubscription(me.rights) ? await getSubscription() : undefined;
  const installer = mayDownload(me.rights) ? me.company : undefined;
  return (
    <>
      <AllDevicesHead subscription={subscription} installer={installer} />
      <Suspense fallback={<LoadingState />}>
        <List
          show={filterOf(asked.show)}
          page={pageOf(asked.page)}
          timeZone={me.time_zone}
          installer={installer}
          subscription={subscription}
        />
      </Suspense>
    </>
  );
}

async function List({
  timeZone,
  ...asked
}: Pick<ComponentProps<typeof DeviceList>, "show" | "page" | "installer" | "subscription"> & { timeZone: string }) {
  const list = await getDevices(asked.show, asked.page);
  return <DeviceList {...asked} list={list} when={whenOf(new Date().toISOString(), timeZone)} />;
}
