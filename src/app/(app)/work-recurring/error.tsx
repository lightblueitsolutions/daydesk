"use client";

import { RecurringHead } from "@/modules/work/recurring";
import { ErrorState } from "@/ui/states";

export default function RecurringError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <RecurringHead />
      <ErrorState error={error} retry={retry} />
    </>
  );
}
