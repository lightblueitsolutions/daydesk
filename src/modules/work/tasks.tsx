"use client";

import { useTerms } from "@/modules/words/context";
import { NewTask } from "./task-popup";
import type { Choices } from "./work";
import { WorkHead } from "./timer-parts";

/** `choices` is given to people who may add tasks. */
export function AllTasksHead({ choices }: { choices?: Choices }) {
  const { project, task } = useTerms();
  return (
    <WorkHead
      title={`All ${task.many}`}
      description={`${task.One} IDs carry the ${project.one} code (P004-TSK-019); standalone ${task.many} use TSK-0019.`}
      actions={choices && <NewTask choices={choices} />}
    />
  );
}
