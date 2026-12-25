import type { Metadata } from "next";
import { Suspense } from "react";
import { getMe } from "@/modules/me/data";
import { getSignIns } from "@/modules/device-logs/data";
import type { Reader } from "@/modules/device-logs/list";
import { FailedSignIns, SignInsHead } from "@/modules/device-logs/sign-ins";
import { readerOf } from "@/modules/device-logs/reader";
import { firstPage } from "@/modules/sign-in/addresses";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Failed Windows sign-ins" };
export const instant = false;

export default async function LogPage(props: { searchParams: Promise<{ page?: string | string[] }> }) {
  const [me, asked] = await Promise.all([getMe(), props.searchParams]);
  if (!me.rights.includes("monitoring.view")) return <NotFound home={firstPage} />;
  const page = pageOf(asked.page);
  return (
    <>
      <SignInsHead />
      <Suspense key={page} fallback={<LoadingState />}>
        <List page={page} reader={readerOf(me)} />
      </Suspense>
    </>
  );
}

const List = async (props: { page: number; reader: Reader }) => (
  <FailedSignIns log={await getSignIns(props.page)} {...props} />
);
