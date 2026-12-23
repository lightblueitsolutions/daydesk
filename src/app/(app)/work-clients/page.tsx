import type { Metadata } from "next";
import { Suspense } from "react";
import { firstPage } from "@/modules/sign-in/addresses";
import { Clients, ClientsHead } from "@/modules/work/clients";
import { getClients, openWork } from "@/modules/work/data";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const instant = false;
export const metadata: Metadata = { title: "Clients" };

type Props = { searchParams: Promise<Partial<Record<"page" | "archived", string | string[]>>> };

export default async function ClientsPage({ searchParams }: Props) {
  const [me, asked] = await Promise.all([openWork(), searchParams]);
  if (!me?.rights.includes("clients.view")) return <NotFound home={firstPage} />;
  return (
    <Suspense
      fallback={
        <>
          <ClientsHead />
          <LoadingState />
        </>
      }
    >
      <List page={pageOf(asked.page)} archived={pageOf(asked.archived)} />
    </Suspense>
  );
}

async function List(asked: { page: number; archived: number }) {
  const list = await getClients(asked);
  return (
    <>
      <ClientsHead start={list.may_edit ? list : undefined} />
      <Clients list={list} {...asked} />
    </>
  );
}
