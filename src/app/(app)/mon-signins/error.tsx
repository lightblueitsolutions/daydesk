"use client";

import { PageHead } from "@/ui/page";
import { ErrorState } from "@/ui/states";

export default function LogError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <PageHead title="Failed Windows sign-ins" />
      <ErrorState error={error} retry={retry} />
    </>
  );
}
