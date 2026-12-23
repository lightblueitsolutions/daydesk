import type { Metadata } from "next";
import { Suspense } from "react";
import { getWords } from "@/modules/company/mine";
import { firstPage } from "@/modules/sign-in/addresses";
import { getChoices, getTasks, openWork } from "@/modules/work/data";
import { AllTasksHead, TaskList } from "@/modules/work/tasks";
import { filterOf, type Filter } from "@/modules/work/work";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const instant = false;

export async function generateMetadata(): Promise<Metadata> {
  return { title: `All ${(await getWords()).task.many}` };
}

type Props = { searchParams: Promise<Partial<Record<"show" | "page", string | string[]>>> };

export default async function AllTasksPage({ searchParams }: Props) {
  const [mine, asked] = await Promise.all([openWork(), searchParams]);
  if (!mine) return <NotFound home={firstPage} />;
  return (
    <Suspense
      fallback={
        <>
          <AllTasksHead />
          <LoadingState />
        </>
      }
    >
      <All show={filterOf(asked.show)} page={pageOf(asked.page)} />
    </Suspense>
  );
}

async function All(asked: { show: Filter; page: number }) {
  const [list, offered] = await Promise.all([getTasks(asked), getChoices()]);
  const choices = offered.may_add ? offered : undefined;
  return (
    <>
      <AllTasksHead choices={choices} />
      <TaskList {...asked} list={list} place={{ path: "/work-tasks" }} choices={choices} />
    </>
  );
}
