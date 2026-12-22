import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { shortMomentOf } from "@/lib/dates";
import { getMe } from "@/modules/me/data";
import { firstPage } from "@/modules/sign-in/addresses";
import { maySeeSubscription } from "@/modules/subscription/data";
import { getSupportAccess } from "@/modules/support/data";
import { SupportHead } from "@/modules/support/head";
import { SupportAccess } from "@/modules/support/panel";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Support Access" };
export const instant = false;

export default async function SupportPage() {
  const me = await getMe();
  if (!maySeeSubscription(me.rights)) redirect(firstPage);
  return (
    <>
      <SupportHead />
      <Suspense fallback={<LoadingState />}>
        <Access timeZone={me.time_zone} />
      </Suspense>
    </>
  );
}

async function Access({ timeZone }: { timeZone: string }) {
  const endsAt = await getSupportAccess();
  return <SupportAccess until={endsAt && shortMomentOf(endsAt, timeZone)} />;
}
