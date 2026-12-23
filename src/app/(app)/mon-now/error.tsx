"use client";

import { BoardHead } from "@/modules/overview/board";
import { ErrorState } from "@/ui/states";

export default function WorkingNowError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <>
      <BoardHead />
      <ErrorState text="Live board paused: reconnecting." error={error} retry={retry} />
    </>
  );
}
