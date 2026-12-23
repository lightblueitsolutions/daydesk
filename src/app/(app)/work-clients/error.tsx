"use client";

import { ClientsHead } from "@/modules/work/clients";
import { ErrorState } from "@/ui/states";

export default function ClientsError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <ClientsHead />
      <ErrorState error={error} retry={retry} />
    </>
  );
}
