"use client";

import { RatesHead } from "@/modules/work/rates";
import { ErrorState } from "@/ui/states";

export default function RatesError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <RatesHead />
      <ErrorState error={error} retry={retry} />
    </>
  );
}
