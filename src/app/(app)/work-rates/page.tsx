import type { Metadata } from "next";
import { Suspense } from "react";
import { openSettings } from "@/modules/settings/server";
import { getRates } from "@/modules/work/data";
import { Rates, RatesHead } from "@/modules/work/rates";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const instant = false;
export const metadata: Metadata = { title: "Rates and Currencies" };

export default async function RatesPage({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  const [, asked] = await Promise.all([openSettings("/work-rates"), searchParams]);
  return (
    <Suspense
      fallback={
        <>
          <RatesHead />
          <LoadingState />
        </>
      }
    >
      <List page={pageOf(asked.page)} />
    </Suspense>
  );
}

async function List({ page }: { page: number }) {
  const list = await getRates(page);
  return (
    <>
      <RatesHead list={list} />
      <Rates list={list} page={page} />
    </>
  );
}
