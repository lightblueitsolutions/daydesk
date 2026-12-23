"use client";

import { PageHead } from "@/ui/page";
import { ErrorState } from "@/ui/states";

export default function PrintJobsError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <PageHead title="Print jobs" />
      <ErrorState text="Couldn't load print jobs." error={error} retry={retry} />
    </>
  );
}
