"use client";

import { useTerms } from "@/modules/words/context";
import { PageHead } from "@/ui/page";

export function AllPcsHead() {
  const { location } = useTerms();
  return <PageHead title="All PCs" description={`Every PC, one panel per ${location.one}.`} />;
}
