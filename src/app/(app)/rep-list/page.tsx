import type { Metadata } from "next";
import { Suspense } from "react";
import { getMe } from "@/modules/me/data";
import { getChoices } from "@/modules/reports/data";
import { ReportList, ReportsHead } from "@/modules/reports/list";
import { firstPage } from "@/modules/sign-in/addresses";
import { NotFound } from "@/ui/not-found";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Standard reports" };
export const instant = false;

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ file?: string | string[] }> }) {
  const [me, { file }] = await Promise.all([getMe(), searchParams]);
  if (!me.rights.includes("reports.view")) return <NotFound home={firstPage} />;
  return (
    <>
      <ReportsHead />
      <Suspense fallback={<LoadingState />}>
        <List file={file === "gone" || file === "wait" ? file : undefined} />
      </Suspense>
    </>
  );
}

const List = async ({ file }: { file?: "gone" | "wait" }) => (
  <ReportList reports={(await getChoices()).reports} file={file} />
);
