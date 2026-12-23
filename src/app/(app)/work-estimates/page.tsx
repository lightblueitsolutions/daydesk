import type { Metadata } from "next";
import { Suspense } from "react";
import { firstPage } from "@/modules/sign-in/addresses";
import { getEstimates, openWork } from "@/modules/work/data";
import { Estimates, EstimatesHead } from "@/modules/work/estimates";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const instant = false;
export const metadata: Metadata = { title: "Estimated vs actual" };

export default async function EstimatesPage({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  const [me, asked] = await Promise.all([openWork(), searchParams]);
  if (!me) return <NotFound home={firstPage} />;
  return (
    <Suspense
      fallback={
        <>
          <EstimatesHead />
          <LoadingState />
        </>
      }
    >
      <List page={pageOf(asked.page)} />
    </Suspense>
  );
}

async function List({ page }: { page: number }) {
  const list = await getEstimates(page);
  return (
    <>
      <EstimatesHead percent={list.over_percent} />
      <Estimates list={list} page={page} />
    </>
  );
}
