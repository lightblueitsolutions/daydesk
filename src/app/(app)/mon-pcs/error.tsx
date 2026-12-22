"use client";

import { AllPcsHead } from "@/modules/pcs/head";
import { ErrorState } from "@/ui/states";

export default function AllPcsError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <AllPcsHead />
      <ErrorState text="Couldn't load PCs." error={error} retry={retry} />
    </>
  );
}
