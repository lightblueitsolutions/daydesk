"use client";

import { ErrorState } from "@/ui/states";

export default function WorkHomeError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorState text="Couldn't load the dashboard." error={error} retry={retry} />;
}
