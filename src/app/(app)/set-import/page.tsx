import type { Metadata } from "next";
import { Suspense } from "react";
import { ImportHead, ImportSteps } from "@/modules/import/import";
import { getImports } from "@/modules/import/data";
import { getMe } from "@/modules/me/data";
import { firstPage } from "@/modules/sign-in/addresses";
import { NotFound } from "@/ui/not-found";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Import from spreadsheet" };
export const instant = false;
/** In seconds. The invitations of a long list go out after the answer. */
export const maxDuration = 300;

export default async function ImportPage() {
  const me = await getMe();
  if (!me.rights.includes("masters.manage")) return <NotFound home={firstPage} />;
  return (
    <>
      <ImportHead />
      <Suspense fallback={<LoadingState />}>
        <Steps />
      </Suspense>
    </>
  );
}

const Steps = async () => <ImportSteps kinds={await getImports()} />;
