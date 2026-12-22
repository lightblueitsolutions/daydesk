import type { Metadata } from "next";
import { Suspense } from "react";
import { getMe } from "@/modules/me/data";
import { getPcs } from "@/modules/pcs/data";
import { AllPcsHead } from "@/modules/pcs/head";
import { PcList } from "@/modules/pcs/list";
import { mayOpenPcs, whenOf } from "@/modules/pcs/pc";
import { firstPage } from "@/modules/sign-in/addresses";
import { NotFound } from "@/ui/not-found";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "All PCs" };
export const instant = false;

export default async function AllPcsPage() {
  const me = await getMe();
  if (!mayOpenPcs(me.rights)) return <NotFound home={firstPage} />;
  return (
    <>
      <AllPcsHead />
      <Suspense fallback={<LoadingState />}>
        <List timeZone={me.time_zone} mayInstall={me.rights.includes("program.download")} />
      </Suspense>
    </>
  );
}

async function List({ timeZone, mayInstall }: { timeZone: string; mayInstall: boolean }) {
  const pcs = await getPcs();
  return <PcList pcs={pcs} mayInstall={mayInstall} when={whenOf(new Date().toISOString(), timeZone)} />;
}
