import type { Metadata } from "next";
import { Suspense } from "react";
import { getWords } from "@/modules/company/mine";
import { firstPage } from "@/modules/sign-in/addresses";
import { getChoices, getTask, openWork } from "@/modules/work/data";
import { OneTask } from "@/modules/work/task";
import { taskCode } from "@/modules/work/work";
import { NotFound } from "@/ui/not-found";
import { LoadingState } from "@/ui/states";
import { WorkHead } from "@/modules/work/timer-parts";

type Props = { params: Promise<{ code: string }> };

export const instant = false;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: taskCode((await params).code) ?? "Page not found" };
}

/** Opened as /task-P001-TSK-004 (next.config.ts). */
export default async function TaskPage({ params }: Props) {
  const [me, typed, { task }] = await Promise.all([openWork(), params, getWords()]);
  if (!me) return <NotFound home={firstPage} />;
  const code = taskCode(typed.code);
  if (!code) return <NotFound home="/work-tasks" />;
  return (
    <Suspense
      fallback={
        <>
          <WorkHead back={{ href: "/work-tasks", label: `All ${task.many}` }} title={code} />
          <LoadingState />
        </>
      }
    >
      <One code={code} timeZone={me.time_zone} />
    </Suspense>
  );
}

async function One({ code, timeZone }: { code: string; timeZone: string }) {
  const [task, choices] = await Promise.all([getTask(code), getChoices()]);
  if (!task) return <NotFound home="/work-tasks" />;
  // Keyed, so that nothing typed on one task stays on the next.
  return <OneTask key={task.id} task={task} timeZone={timeZone} choices={task.may_edit ? choices : undefined} />;
}
