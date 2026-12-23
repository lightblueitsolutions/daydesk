"use client";

import { PlaceHead } from "@/modules/overview/place";
import { useTerms } from "@/modules/words/context";
import { ErrorState } from "@/ui/states";

export default function PlaceError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <PlaceHead title={useTerms().location.One} />
      <ErrorState error={error} retry={retry} />
    </>
  );
}
