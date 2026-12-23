"use client";

import { ErrorState } from "@/ui/states";

export default function MyWorkError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorState error={error} retry={retry} />;
}
