import type { Metadata } from "next";
import { Suspense } from "react";
import { firstPage } from "@/modules/sign-in/addresses";
import { Budgets, BudgetsHead } from "@/modules/work/budgets";
import { getBudgets, openWork } from "@/modules/work/data";
import { projectCode } from "@/modules/work/work";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

type Props = { searchParams: Promise<Partial<Record<"page" | "project", string | string[]>>> };

export const instant = false;
export const metadata: Metadata = { title: "Budgets" };

export default async function BudgetsPage({ searchParams }: Props) {
  const [me, asked] = await Promise.all([openWork(), searchParams]);
  if (!me?.rights.includes("budgets.view")) return <NotFound home={firstPage} />;
  return (
    <Suspense
      fallback={
        <>
          <BudgetsHead />
          <LoadingState />
        </>
      }
    >
      <List page={pageOf(asked.page)} chosen={projectCode(String(asked.project ?? ""))} />
    </Suspense>
  );
}

async function List({ page, chosen }: { page: number; chosen?: string }) {
  const list = await getBudgets({ page, chosen });
  return (
    <>
      <BudgetsHead isTeam={list.is_team} />
      <Budgets list={list} page={page} />
    </>
  );
}
