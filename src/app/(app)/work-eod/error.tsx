"use client";

import { ReportsHead } from "@/modules/work/reports";
import { ErrorState } from "@/ui/states";

export default function ReportsError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <ReportsHead />
      <ErrorState error={error} retry={retry} />
    </>
  );
}
