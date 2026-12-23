"use client";

import { FieldsHead } from "@/modules/work/fields";
import { ErrorState } from "@/ui/states";

export default function FieldsError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <FieldsHead />
      <ErrorState error={error} retry={retry} />
    </>
  );
}
