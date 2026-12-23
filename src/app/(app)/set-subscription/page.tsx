import type { Metadata } from "next";
import { Suspense } from "react";
import { openSettings } from "@/modules/settings/server";
import { getSubscription } from "@/modules/subscription/data";
import { SubscriptionHead, SubscriptionPage } from "@/modules/subscription/page";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Subscription" };
export const instant = false;

export default async function Page() {
  const me = await openSettings("/set-subscription");
  return (
    <Suspense
      fallback={
        <>
          <SubscriptionHead />
          <LoadingState />
        </>
      }
    >
      <Loaded timeZone={me.time_zone} />
    </Suspense>
  );
}

async function Loaded({ timeZone }: { timeZone: string }) {
  const subscription = await getSubscription();
  return <SubscriptionPage subscription={subscription} now={new Date().toISOString()} timeZone={timeZone} />;
}
