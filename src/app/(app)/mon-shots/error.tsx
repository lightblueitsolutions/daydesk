"use client";

import { PageHead } from "@/ui/page";
import { ErrorState } from "@/ui/states";

export default function ShotsError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <PageHead title="Screenshots" />
      <ErrorState error={error} retry={retry} />
    </>
  );
}
