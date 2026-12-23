import type { Metadata } from "next";
import { Suspense } from "react";
import { getWords } from "@/modules/company/mine";
import { firstPage } from "@/modules/sign-in/addresses";
import { getChoices, getProject, getTasks, openWork } from "@/modules/work/data";
import { OneProject } from "@/modules/work/project";
import { filterOf, projectCode, type Filter } from "@/modules/work/work";
import { NotFound } from "@/ui/not-found";
import { PageHead } from "@/ui/page";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";

type Props = {
  params: Promise<{ code: string }>;
  searchParams: Promise<Partial<Record<"board" | "show" | "page", string | string[]>>>;
};

export const instant = false;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: projectCode((await params).code) ?? "Page not found" };
}

/** Opened as /project-P001 (next.config.ts). */
export default async function ProjectPage({ params, searchParams }: Props) {
  const [mine, typed, asked, { project }] = await Promise.all([openWork(), params, searchParams, getWords()]);
  if (!mine) return <NotFound home={firstPage} />;
  const code = projectCode(typed.code);
  if (!code) return <NotFound home="/work-projects" />;
  return (
    <Suspense
      fallback={
        <>
          <PageHead back={{ href: "/work-projects", label: project.Many }} title={code} />
          <LoadingState />
        </>
      }
    >
      <One code={code} board={String(asked.board)} show={filterOf(asked.show)} page={pageOf(asked.page)} />
    </Suspense>
  );
}

async function One({ code, board, ...asked }: { code: string; board: string; show: Filter; page: number }) {
  const [project, choices] = await Promise.all([getProject(code), getChoices()]);
  if (!project) return <NotFound home="/work-projects" />;
  const open = (project.boards.find((one) => one.id === board) ?? project.boards[0]!).id;
  const list = await getTasks({ ...asked, project: project.id, board: open });
  return <OneProject {...asked} project={project} board={open} list={list} choices={choices} />;
}
