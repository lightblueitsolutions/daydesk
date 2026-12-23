"use client";

import { price, type Subscription } from "@/modules/subscription/plan";
import { RequestSeats } from "@/modules/subscription/request-seats";
import { useTerms } from "@/modules/words/context";
import { PageHead } from "@/ui/page";
import { DownloadInstaller } from "./download";

/** What seats cost is the Super Admin's to see, so only they get `subscription`. */
export function AllPcsHead(props: {
  subscription?: Subscription | null;
  /** The company's name, for someone who may download the program. */
  installer?: string;
}) {
  const { subscription, installer } = props;
  const { location } = useTerms();
  return (
    <PageHead
      title="All PCs"
      description={
        subscription?.pc_seats
          ? `${subscription.pcs_used} of ${subscription.pc_seats} PC seats used · ${price(subscription.pc_price, subscription)} per PC whatever its type, including a Multi-user PC used by several people`
          : `Every PC, one panel per ${location.one}.`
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
