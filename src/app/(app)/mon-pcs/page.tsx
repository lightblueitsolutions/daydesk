import type { Metadata } from "next";
import { Suspense, type ComponentProps } from "react";
import { getMe } from "@/modules/me/data";
import { getPcs } from "@/modules/pcs/data";
import { AllPcsHead } from "@/modules/pcs/head";
import { PcList } from "@/modules/pcs/list";
import { mayOpenPcs, whenOf } from "@/modules/pcs/pc";
import { firstPage } from "@/modules/sign-in/addresses";
import { getSubscription, maySeeSubscription } from "@/modules/subscription/data";
import { NotFound } from "@/ui/not-found";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "All PCs" };
export const instant = false;

export default async function AllPcsPage() {
  const me = await getMe();
  if (!mayOpenPcs(me.rights)) return <NotFound home={firstPage} />;
  const subscription = maySeeSubscription(me.rights) ? await getSubscription() : undefined;
  return (
    <>
      <AllPcsHead subscription={subscription} />
      <Suspense fallback={<LoadingState />}>
        <List timeZone={me.time_zone} mayInstall={me.rights.includes("program.download")} subscription={subscription} />
      </Suspense>
    </>
  );
}

async function List({
  timeZone,
  ...rest
}: Pick<ComponentProps<typeof PcList>, "mayInstall" | "subscription"> & { timeZone: string }) {
  const pcs = await getPcs();
  return <PcList {...rest} pcs={pcs} when={whenOf(new Date().toISOString(), timeZone)} />;
}
