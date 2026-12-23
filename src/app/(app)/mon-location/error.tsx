"use client";

import { PageHead } from "@/ui/page";
import { ErrorState } from "@/ui/states";

export default function LogError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      {/* words-ok: the name of a page */}
      <PageHead title="Location snapshots" />
      <ErrorState error={error} retry={retry} />
    </>
  );
}
