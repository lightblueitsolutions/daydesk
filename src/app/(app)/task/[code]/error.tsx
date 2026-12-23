"use client";

import { useTerms } from "@/modules/words/context";
import { PageHead } from "@/ui/page";
import { ErrorState } from "@/ui/states";

export default function TaskError({ error, retry }: { error: unknown; retry: () => void }) {
  const { task } = useTerms();
  return (
    <>
      <PageHead back={{ href: "/work-tasks", label: `All ${task.many}` }} title={task.One} />
      <ErrorState text={`Couldn't load this ${task.one}.`} error={error} retry={retry} />
    </>
  );
}
