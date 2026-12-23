import type { Metadata } from "next";
import { Suspense, type ComponentProps } from "react";
import { getMe } from "@/modules/me/data";
import { getPcs } from "@/modules/pcs/data";
import { AllPcsHead } from "@/modules/pcs/head";
import { PcList } from "@/modules/pcs/list";
import { filterOf, mayDownload, mayOpenPcs, whenOf } from "@/modules/pcs/pc";
import { firstPage } from "@/modules/sign-in/addresses";
import { getSubscription, maySeeSubscription } from "@/modules/subscription/data";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "All PCs" };
export const instant = false;

type Props = { searchParams: Promise<Partial<Record<"show" | "page", string | string[]>>> };

export default async function AllPcsPage({ searchParams }: Props) {
  const [me, asked] = await Promise.all([getMe(), searchParams]);
  if (!mayOpenPcs(me.rights)) return <NotFound home={firstPage} />;
  const subscription = maySeeSubscription(me.rights) ? await getSubscription() : undefined;
  const installer = mayDownload(me.rights) ? me.company : undefined;
  return (
    <>
      <AllPcsHead subscription={subscription} installer={installer} />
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
}: Pick<ComponentProps<typeof PcList>, "show" | "page" | "installer" | "subscription"> & { timeZone: string }) {
  const list = await getPcs(asked.show, asked.page);
  return <PcList {...asked} list={list} when={whenOf(new Date().toISOString(), timeZone)} />;
}
