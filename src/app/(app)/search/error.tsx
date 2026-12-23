"use client";

import { useSearchParams } from "next/navigation";
import { SearchHead } from "@/modules/search/results";
import { ErrorState } from "@/ui/states";

export default function SearchError({ error, retry }: { error: unknown; retry: () => void }) {
  const words = useSearchParams().get("q")?.trim() ?? "";
  return (
    <>
      <SearchHead words={words} />
      <ErrorState error={error} retry={retry} />
    </>
  );
}
