import type { Metadata } from "next";
import { Suspense } from "react";
import { getMe } from "@/modules/me/data";
import { getPc } from "@/modules/pcs/data";
import { backToAllPcs } from "@/modules/pcs/head";
import { OnePc } from "@/modules/pcs/one";
import { mayOpenPcs, pcNumber } from "@/modules/pcs/pc";
import { firstPage } from "@/modules/sign-in/addresses";
import { NotFound } from "@/ui/not-found";
import { PageHead } from "@/ui/page";
import { LoadingState } from "@/ui/states";

type Props = { params: Promise<{ number: string }> };

export const instant = false;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: pcNumber((await params).number) ?? "Page not found" };
}

/** Opened as /pc-PC-001 (next.config.ts). */
export default async function OnePcPage({ params }: Props) {
  const [me, typed] = await Promise.all([getMe(), params]);
  if (!mayOpenPcs(me.rights)) return <NotFound home={firstPage} />;
  const number = pcNumber(typed.number);
  if (!number) return <NotFound home={backToAllPcs.href} />;
  return (
    <Suspense
      fallback={
        <>
          <PageHead back={backToAllPcs} title={number} />
          <LoadingState />
        </>
      }
    >
      <One number={number} timeZone={me.time_zone} />
    </Suspense>
  );
}

async function One({ number, timeZone }: { number: string; timeZone: string }) {
  const found = await getPc(number, timeZone);
  return found ? <OnePc {...found} /> : <NotFound home={backToAllPcs.href} />;
}
