import type { Metadata } from "next";
import { Suspense } from "react";
import { openSettings } from "@/modules/settings/server";
import { getFields } from "@/modules/work/data";
import { CompanyFields, FieldsHead } from "@/modules/work/fields";
import { LoadingState } from "@/ui/states";

export const metadata: Metadata = { title: "Fields, Task Types and Skills" }; // words-ok: menu label
export const instant = false;

export default async function FieldsPage() {
  await openSettings("/work-fields");
  return (
    <>
      <FieldsHead />
      <Suspense fallback={<LoadingState />}>
        <Lists />
      </Suspense>
    </>
  );
}

const Lists = async () => <CompanyFields page={await getFields()} />;
