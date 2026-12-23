"use client";

import { SearchHead } from "@/modules/search/results";
import { ErrorState } from "@/ui/states";

export default function SearchError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <SearchHead words="" />
      <ErrorState error={error} retry={retry} />
    </>
  );
}
