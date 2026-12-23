"use client";

import { PageHead } from "@/ui/page";
import { ErrorState } from "@/ui/states";

export default function LogError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <PageHead title="Network" />
      <ErrorState error={error} retry={retry} />
    </>
  );
}
