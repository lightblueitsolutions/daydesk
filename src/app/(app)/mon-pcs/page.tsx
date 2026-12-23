import type { Metadata } from "next";
import { Suspense } from "react";
import { getMe } from "@/modules/me/data";
import { getPcs } from "@/modules/pcs/data";
import { AllPcsHead } from "@/modules/pcs/head";
import { PcList } from "@/modules/pcs/list";
import { filterOf, mayOpenPcs, whenOf, type Filter } from "@/modules/pcs/pc";
import { firstPage } from "@/modules/sign-in/addresses";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "All PCs" };
export const instant = false;

type Props = { searchParams: Promise<Partial<Record<"show" | "page", string | string[]>>> };

export default async function AllPcsPage({ searchParams }: Props) {
  const [me, asked] = await Promise.all([getMe(), searchParams]);
  if (!mayOpenPcs(me.rights)) return <NotFound home={firstPage} />;
  return (
    <>
      <AllPcsHead />
      <Suspense fallback={<LoadingState />}>
        <List
          show={filterOf(asked.show)}
          page={pageOf(asked.page)}
          timeZone={me.time_zone}
          mayInstall={me.rights.includes("program.download")}
        />
      </Suspense>
    </>
  );
}

async function List(asked: { show: Filter; page: number; timeZone: string; mayInstall: boolean }) {
  const list = await getPcs(asked.show, asked.page);
  return <PcList {...asked} list={list} when={whenOf(new Date().toISOString(), asked.timeZone)} />;
}
