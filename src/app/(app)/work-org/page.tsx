import type { Metadata } from "next";
import { Suspense } from "react";
import { firstPage } from "@/modules/sign-in/addresses";
import { getArchive, getOrgChart, openWork } from "@/modules/work/data";
import { OrgAndArchive, OrgHead } from "@/modules/work/org";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Org chart and archive" };
export const instant = false;

type Props = { searchParams: Promise<{ page?: string | string[] }> };

export default async function OrgPage({ searchParams }: Props) {
  if (!(await openWork())) return <NotFound home={firstPage} />;
  const page = pageOf((await searchParams).page);
  return (
    <>
      <OrgHead />
      <Suspense fallback={<LoadingState />}>
        <Both page={page} />
      </Suspense>
    </>
  );
}

async function Both({ page }: { page: number }) {
  const [people, archive] = await Promise.all([getOrgChart(), getArchive(page)]);
  return <OrgAndArchive people={people} archive={archive} page={page} />;
}
