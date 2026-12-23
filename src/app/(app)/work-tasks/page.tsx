import type { Metadata } from "next";
import { Suspense } from "react";
import { getWords } from "@/modules/company/mine";
import { firstPage } from "@/modules/sign-in/addresses";
import { getChoices, getTasks, openWork } from "@/modules/work/data";
import { AllTasksHead } from "@/modules/work/tasks";
import { TaskViews } from "@/modules/work/views";
import { filterOf, viewOf, type Look } from "@/modules/work/work";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const instant = false;

export async function generateMetadata(): Promise<Metadata> {
  return { title: `All ${(await getWords()).task.many}` };
}

type Props = { searchParams: Promise<Partial<Record<"view" | "show" | "page", string | string[]>>> };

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
      <All view={viewOf(asked.view)} show={filterOf(asked.show)} page={pageOf(asked.page)} />
    </Suspense>
  );
}

async function All(look: Look) {
  const [list, offered] = await Promise.all([getTasks(look), getChoices()]);
  const choices = offered.may_add ? offered : undefined;
  return (
    <>
      <AllTasksHead choices={choices} />
      <TaskViews list={list} look={look} place={{ path: "/work-tasks" }} choices={choices} />
    </>
  );
}
