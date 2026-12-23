"use client";

import { LiveHead } from "@/modules/live/page";
import { ErrorState } from "@/ui/states";

export default function LiveError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <LiveHead />
      <ErrorState text="Couldn't load the wall." error={error} retry={retry} />
    </>
  );
}
