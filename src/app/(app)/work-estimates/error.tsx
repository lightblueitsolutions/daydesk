"use client";

import { EstimatesHead } from "@/modules/work/estimates";
import { ErrorState } from "@/ui/states";

export default function EstimatesError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <EstimatesHead />
      <ErrorState error={error} retry={retry} />
    </>
  );
}
