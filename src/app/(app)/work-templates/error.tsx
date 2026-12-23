"use client";

import { TemplatesHead } from "@/modules/work/templates";
import { ErrorState } from "@/ui/states";

export default function TemplatesError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <TemplatesHead />
      <ErrorState error={error} retry={retry} />
    </>
  );
}
