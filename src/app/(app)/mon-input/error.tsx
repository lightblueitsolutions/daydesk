"use client";

import { TypingHead } from "@/modules/activity/typing";
import { ErrorState } from "@/ui/states";

export default function TypingError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <TypingHead />
      <ErrorState text="Couldn't load input counts." error={error} retry={retry} />
    </>
  );
}
