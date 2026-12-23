"use client";

import { ErrorState } from "@/ui/states";

/** A page that couldn't be loaded. The menu and the top bar stay. */
export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorState error={error} retry={retry} />;
}
