import type { Metadata } from "next";
import { Suspense } from "react";
import { getWords } from "@/modules/company/mine";
import { firstPage } from "@/modules/sign-in/addresses";
import { getChoices, getProjects, openWork } from "@/modules/work/data";
import { ProjectList, ProjectsHead } from "@/modules/work/projects";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

export const instant = false;

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getWords()).project.Many };
}

type Props = { searchParams: Promise<{ page?: string | string[] }> };

export default async function ProjectsPage({ searchParams }: Props) {
  if (!(await openWork())) return <NotFound home={firstPage} />;
  const page = pageOf((await searchParams).page);
  return (
    <Suspense
      fallback={
        <>
          <ProjectsHead />
          <LoadingState />
        </>
      }
    >
      <All page={page} />
    </Suspense>
  );
}

async function All({ page }: { page: number }) {
  const [list, offered] = await Promise.all([getProjects(page), getChoices()]);
  const choices = list.may_create ? offered : undefined;
  return (
    <>
      <ProjectsHead choices={choices} />
      <ProjectList list={list} page={page} choices={choices} today={offered.today} />
    </>
  );
}
