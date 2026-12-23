"use client";

import { ChecksHead } from "@/modules/work/checks-page";
import { ErrorState } from "@/ui/states";

export default function ChecksError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <ChecksHead />
      <ErrorState error={error} retry={retry} />
    </>
  );
}
