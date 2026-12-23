import type { Metadata } from "next";
import { Suspense } from "react";
import { dateIn } from "@/modules/activity/day";
import { getMe } from "@/modules/me/data";
import { getPrints } from "@/modules/printing/data";
import { PrintJobs, PrintJobsHead } from "@/modules/printing/page";
import { firstPage } from "@/modules/sign-in/addresses";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Print jobs" };
export const instant = false;

export default async function PrintJobsPage(props: { searchParams: Promise<{ page?: string | string[] }> }) {
  const [{ rights, time_zone }, asked] = await Promise.all([getMe(), props.searchParams]);
  if (!rights.includes("monitoring.view")) return <NotFound home={firstPage} />;
  const page = pageOf(asked.page);
  return (
    <>
      <PrintJobsHead />
      <Suspense key={page} fallback={<LoadingState />}>
        <List page={page} today={dateIn(time_zone)} />
      </Suspense>
    </>
  );
}

const List = async (props: { page: number; today: string }) => (
  <PrintJobs {...await getPrints(props.page)} {...props} />
);
