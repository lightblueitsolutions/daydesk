"use client";

import { useTerms } from "@/modules/words/context";
import { ErrorState } from "@/ui/states";
import { WorkHead } from "@/modules/work/timer-parts";

export default function TaskError({ error, retry }: { error: unknown; retry: () => void }) {
  const { task } = useTerms();
  return (
    <>
      <WorkHead back={{ href: "/work-tasks", label: `All ${task.many}` }} title={task.One} />
      <ErrorState text={`Couldn't load this ${task.one}.`} error={error} retry={retry} />
    </>
  );
}
