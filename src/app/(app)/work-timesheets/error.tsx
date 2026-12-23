"use client";

import { TimesheetsHead } from "@/modules/work/timesheets";
import { ErrorState } from "@/ui/states";

export default function TimesheetsError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <TimesheetsHead />
      <ErrorState error={error} retry={retry} />
    </>
  );
}
