import type { Metadata } from "next";
import { Suspense } from "react";
import { getMe } from "@/modules/me/data";
import { getPcLogs } from "@/modules/pc-logs/data";
import { getChoices, getPc, getPcHistory } from "@/modules/pcs/data";
import { OnePc } from "@/modules/pcs/one";
import { backToAllPcs, mayOpenPcs, pcNumber } from "@/modules/pcs/pc";
import { firstPage } from "@/modules/sign-in/addresses";
import { getSubscription, maySeeSubscription } from "@/modules/subscription/data";
import { RequestSeats } from "@/modules/subscription/request-seats";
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
      <One
        number={number}
        timeZone={me.time_zone}
        maySetUp={me.rights.includes("pcs.manage")}
        mayAsk={maySeeSubscription(me.rights)}
      />
    </Suspense>
  );
}

async function One(props: { number: string; timeZone: string; maySetUp: boolean; mayAsk: boolean }) {
  const [found, logs, history, choices] = await Promise.all([
    getPc(props.number, props.timeZone),
    getPcLogs(props.number),
    getPcHistory(props.number),
    props.maySetUp ? getChoices() : null,
  ]);
  if (!found || !logs || !history) return <NotFound home={backToAllPcs.href} />;
  const subscription = props.mayAsk && found.pc.seat === "waiting" && (await getSubscription());
  return (
    <OnePc
      {...found}
      logs={logs}
      history={history}
      choices={choices}
      requestSeats={subscription && <RequestSeats inBanner subscription={subscription} />}
    />
  );
}
