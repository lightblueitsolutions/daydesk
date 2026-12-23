"use client";

import { OrgHead } from "@/modules/work/org";
import { ErrorState } from "@/ui/states";

export default function OrgError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <OrgHead />
      <ErrorState error={error} retry={retry} />
    </>
  );
}
