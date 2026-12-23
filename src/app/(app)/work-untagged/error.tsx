"use client";

import { UntaggedHead } from "@/modules/work/untagged";
import { ErrorState } from "@/ui/states";

export default function UntaggedError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <UntaggedHead />
      <ErrorState error={error} retry={retry} />
    </>
  );
}
