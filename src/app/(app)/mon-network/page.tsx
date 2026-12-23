import type { Metadata } from "next";
import { Suspense } from "react";
import { getMe } from "@/modules/me/data";
import { getConnections } from "@/modules/pc-logs/data";
import type { Reader } from "@/modules/pc-logs/list";
import { Connections, NetworkHead } from "@/modules/pc-logs/network";
import { readerOf } from "@/modules/pc-logs/reader";
import { firstPage } from "@/modules/sign-in/addresses";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Network" };
export const instant = false;

export default async function LogPage(props: { searchParams: Promise<{ page?: string | string[] }> }) {
  const [me, asked] = await Promise.all([getMe(), props.searchParams]);
  if (!me.rights.includes("monitoring.view")) return <NotFound home={firstPage} />;
  const page = pageOf(asked.page);
  return (
    <>
      <NetworkHead />
      <Suspense key={page} fallback={<LoadingState />}>
        <List page={page} reader={readerOf(me)} />
      </Suspense>
    </>
  );
}

const List = async (props: { page: number; reader: Reader }) => (
  <Connections log={await getConnections(props.page)} {...props} />
);
