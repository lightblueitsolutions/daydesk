import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getMe } from "@/modules/me/data";
import { getDeviceLogs } from "@/modules/device-logs/data";
import { getChoices, getDevice, getDeviceHistory } from "@/modules/devices/data";
import { OneDevice } from "@/modules/devices/one";
import { backToAllDevices, mayOpenDevices } from "@/modules/devices/device";
import { deviceNumber } from "@/modules/devices/number";
import { firstPage } from "@/modules/sign-in/addresses";
import { getSubscription, maySeeSubscription } from "@/modules/subscription/data";
import { RequestSeats } from "@/modules/subscription/request-seats";
import { NotFound } from "@/ui/not-found";
import { PageHead } from "@/ui/page";
import { LoadingState } from "@/ui/states";

type Props = { params: Promise<{ number: string }> };

export const instant = false;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: deviceNumber((await params).number) ?? "Page not found" };
}

/** Opened as /device-DEV-001 (next.config.ts). */
export default async function OneDevicePage({ params }: Props) {
  const [me, typed] = await Promise.all([getMe(), params]);
  if (!mayOpenDevices(me.rights)) return <NotFound home={firstPage} />;
  const number = deviceNumber(typed.number);
  if (!number) return <NotFound home={backToAllDevices.href} />;
  return (
    <Suspense
      fallback={
        <>
          <PageHead back={backToAllDevices} title={number} />
          <LoadingState />
        </>
      }
    >
      <One
        number={number}
        timeZone={me.time_zone}
        maySetUp={me.rights.includes("devices.manage")}
        mayAsk={maySeeSubscription(me.rights)}
      />
    </Suspense>
  );
}

async function One(props: { number: string; timeZone: string; maySetUp: boolean; mayAsk: boolean }) {
  const [found, logs, history, choices] = await Promise.all([
    getDevice(props.number, props.timeZone),
    getDeviceLogs(props.number),
    getDeviceHistory(props.number),
    props.maySetUp ? getChoices() : null,
  ]);
  if (!found || !logs || !history) return <NotFound home={backToAllDevices.href} />;
  // Found by a number that it had before.
  if (found.device.number !== props.number) redirect(`/device-${found.device.number}`);
  const subscription = props.mayAsk && found.device.seat === "waiting" && (await getSubscription());
  return (
    <OneDevice
      {...found}
      logs={logs}
      history={history}
      choices={choices}
      requestSeats={subscription && <RequestSeats inBanner subscription={subscription} />}
    />
  );
}
