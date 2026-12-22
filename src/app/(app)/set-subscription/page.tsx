import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getMe } from "@/modules/me/data";
import { firstPage } from "@/modules/sign-in/addresses";
import { getSubscription, maySeeSubscription } from "@/modules/subscription/data";
import { SubscriptionHead, SubscriptionPage } from "@/modules/subscription/page";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Subscription" };
export const instant = false;

export default async function Page() {
  const me = await getMe();
  if (!maySeeSubscription(me.rights)) redirect(firstPage);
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
