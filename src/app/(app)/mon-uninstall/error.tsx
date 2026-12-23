"use client";

import { PageHead } from "@/ui/page";
import { ErrorState } from "@/ui/states";

export default function UninstallError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <PageHead title="Uninstall requests" />
      <ErrorState error={error} retry={retry} />
    </>
  );
}
