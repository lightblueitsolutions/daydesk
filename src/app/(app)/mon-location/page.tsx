import type { Metadata } from "next";
import { Suspense } from "react";
import { getMe } from "@/modules/me/data";
import { getSnapshots } from "@/modules/device-logs/data";
import type { Reader } from "@/modules/device-logs/list";
import { LocationHead, Snapshots } from "@/modules/device-logs/location";
import { readerOf } from "@/modules/device-logs/reader";
import { firstPage } from "@/modules/sign-in/addresses";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

// words-ok: the name of a page
export const metadata: Metadata = { title: "Location snapshots" };
export const instant = false;

export default async function LogPage(props: { searchParams: Promise<{ page?: string | string[] }> }) {
  const [me, asked] = await Promise.all([getMe(), props.searchParams]);
  if (!me.rights.includes("monitoring.view")) return <NotFound home={firstPage} />;
  const page = pageOf(asked.page);
  return (
    <>
      <LocationHead />
      <Suspense key={page} fallback={<LoadingState />}>
        <List page={page} reader={readerOf(me)} />
      </Suspense>
    </>
  );
}

async function List(props: { page: number; reader: Reader }) {
  const { on, ...log } = await getSnapshots(props.page);
  return <Snapshots log={log} isOn={on} {...props} />;
}
