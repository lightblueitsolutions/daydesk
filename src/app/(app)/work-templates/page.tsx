import type { Metadata } from "next";
import { Suspense } from "react";
import { firstPage } from "@/modules/sign-in/addresses";
import { getChoices, getTemplates, openWork } from "@/modules/work/data";
import { TemplateList, TemplatesHead } from "@/modules/work/templates";
import { NotFound } from "@/ui/not-found";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Templates" };
export const instant = false;

export default async function TemplatesPage() {
  if (!(await openWork())) return <NotFound home={firstPage} />;
  return (
    <Suspense
      fallback={
        <>
          <TemplatesHead />
          <LoadingState />
        </>
      }
    >
      <All />
    </Suspense>
  );
}

async function All() {
  const [page, choices] = await Promise.all([getTemplates(), getChoices()]);
  return (
    <>
      <TemplatesHead types={page.may_edit ? choices.types : undefined} />
      <TemplateList page={page} choices={choices} />
    </>
  );
}
