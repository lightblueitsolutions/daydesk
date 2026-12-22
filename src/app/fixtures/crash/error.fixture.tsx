"use client";

import { ErrorState } from "@/ui/states";

export default function CrashError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <ErrorState
      error={error}
      retry={() => {
        document.cookie = "mended=yes; Path=/fixtures/crash";
        retry();
      }}
    />
  );
}
