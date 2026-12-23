"use client";

import { PageHead } from "@/ui/page";
import { ErrorState } from "@/ui/states";

export default function RecordingsError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <PageHead title="Recordings" />
      <ErrorState error={error} retry={retry} />
    </>
  );
}
