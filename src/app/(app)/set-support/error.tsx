"use client";

import { SupportHead } from "@/modules/support/head";
import { ErrorState } from "@/ui/states";

export default function SupportError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <SupportHead />
      <ErrorState error={error} retry={retry} />
    </>
  );
}
