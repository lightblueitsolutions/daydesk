"use client";

import { PageHead } from "@/ui/page";
import { ErrorState } from "@/ui/states";

export default function ScreenTextError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <PageHead title="Screen text" />
      <ErrorState error={error} retry={retry} />
    </>
  );
}
