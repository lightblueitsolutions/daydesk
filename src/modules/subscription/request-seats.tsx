"use client";

import { useState } from "react";
import { Button } from "@/ui/button";
import { FormPopup, TextField } from "@/ui/form";
import { requestSeats } from "./actions";
import { askedWords, price, type Subscription } from "./plan";

/** Asks DayDesk for more seats, from the head of a page or from the banner about a device that waits. */
export function RequestSeats({ subscription, inBanner }: { subscription: Subscription; inBanner?: boolean }) {
  // The number of this request, until it is sent.
  const [request, setRequest] = useState<string>();
  const open = () => setRequest(crypto.randomUUID());
  const seats = { inputMode: "numeric", maxLength: 6 } as const;
  return (
    <>
      {inBanner ? (
        <Button small onClick={open}>
          Request more seats
        </Button>
      ) : (
        <Button look="main" icon="plus" onClick={open}>
          Request seats
        </Button>
      )}
      {request && (
        <FormPopup
          title="Request seats"
          save={(typed) => requestSeats(request, typed)}
          saveLabel="Send request"
          done={(typed) => `Request sent · ${askedWords(typed)}`}
          onClose={() => setRequest(undefined)}
        >
          <p className="small muted" style={{ marginBottom: 12 }}>
            DayDesk approves and invoices outside the product (bank transfer). Seats rise as soon as it is approved.
          </p>
          <div className="grid g2">
            {subscription.device_seats > 0 && (
              <TextField
                {...seats}
                name="devices"
                label={`Extra device seats (${price(subscription.device_price, subscription)} / month each)`}
                defaultValue={String(Math.max(subscription.devices_waiting, 1))}
              />
            )}
            {subscription.work_seats > 0 && (
              <TextField
                {...seats}
                name="work"
                label={`Extra Work seats (${price(subscription.work_price, subscription)} / month each)`}
                defaultValue={subscription.device_seats > 0 ? "0" : "1"}
              />
            )}
          </div>
        </FormPopup>
      )}
    </>
  );
}
