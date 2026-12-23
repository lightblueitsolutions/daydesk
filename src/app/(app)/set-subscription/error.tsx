"use client";

import { SubscriptionHead } from "@/modules/subscription/page";
import { ErrorState } from "@/ui/states";

export default function SubscriptionError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <SubscriptionHead />
      <ErrorState error={error} retry={retry} />
    </>
  );
}
