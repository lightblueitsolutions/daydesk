"use client";

import { InsightsHead } from "@/modules/insights/page";
import { ErrorState } from "@/ui/states";

export default function InsightsError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <InsightsHead />
      <ErrorState text="Couldn't load this page." error={error} retry={retry} />
    </>
  );
}
