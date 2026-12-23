"use client";

import { useTerms } from "@/modules/words/context";
import { AllTasksHead } from "@/modules/work/tasks";
import { ErrorState } from "@/ui/states";

export default function AllTasksError({ error, retry }: { error: unknown; retry: () => void }) {
  const { task } = useTerms();
  return (
    <>
      <AllTasksHead />
      <ErrorState text={`Couldn't load ${task.many}.`} error={error} retry={retry} />
    </>
  );
}
