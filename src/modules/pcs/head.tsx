"use client";

import { price, type Subscription } from "@/modules/subscription/plan";
import { RequestSeats } from "@/modules/subscription/request-seats";
import { useTerms } from "@/modules/words/context";
import { PageHead } from "@/ui/page";

/** What seats cost is the Super Admin's to see, so only they get `subscription`. */
export function AllPcsHead({ subscription }: { subscription?: Subscription | null }) {
  const { location } = useTerms();
  return (
    <PageHead
      title="All PCs"
      description={
        subscription?.pc_seats
          ? `${subscription.pcs_used} of ${subscription.pc_seats} PC seats used · ${price(subscription.pc_price, subscription)} per PC whatever its type, including a Multi-user PC used by several people`
          : `Every PC, one panel per ${location.one}.`
      }
      actions={subscription && <RequestSeats subscription={subscription} />}
    />
  );
}
