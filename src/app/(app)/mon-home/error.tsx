"use client";

import { SummaryHead } from "@/modules/overview/summary";
import { ErrorState } from "@/ui/states";

export default function SummaryError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <SummaryHead />
      <ErrorState text="Couldn't load the summary." error={error} retry={retry} />
    </>
  );
}
