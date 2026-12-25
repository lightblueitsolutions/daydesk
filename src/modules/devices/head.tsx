"use client";

import { price, type Subscription } from "@/modules/subscription/plan";
import { RequestSeats } from "@/modules/subscription/request-seats";
import { useTerms } from "@/modules/words/context";
import { PageHead } from "@/ui/page";
import { DownloadInstaller } from "./download";

/** What seats cost is the Super Admin's to see, so only they get `subscription`. */
export function AllDevicesHead(props: {
  subscription?: Subscription | null;
  /** The company's name, for someone who may download the program. */
  installer?: string;
}) {
  const { subscription, installer } = props;
  const { location } = useTerms();
  return (
    <PageHead
      title="All Devices"
      description={
        subscription?.device_seats
          ? `${subscription.devices_used} of ${subscription.device_seats} device seats used · ${price(subscription.device_price, subscription)} per device however it is used, including a multi-user device used by several people`
          : `Every device, one panel per ${location.one}.`
      }
      actions={
        <>
          {installer && <DownloadInstaller company={installer} />}
          {subscription && <RequestSeats subscription={subscription} />}
        </>
      }
    />
  );
}
