import type { Metadata } from "next";
import { Suspense } from "react";
import { getWords } from "@/modules/company/mine";
import { firstPage } from "@/modules/sign-in/addresses";
import { getChoices, getProject, getProjectBudget, getTasks, openWork } from "@/modules/work/data";
import { OneProject } from "@/modules/work/project";
import { filterOf, projectCode, viewOf, type Look } from "@/modules/work/work";
import { NotFound } from "@/ui/not-found";
import { pageOf } from "@/ui/pager";
import { LoadingState } from "@/ui/states";
import { WorkHead } from "@/modules/work/timer-parts";

type Props = {
  params: Promise<{ code: string }>;
  searchParams: Promise<Partial<Record<"board" | "view" | "show" | "page", string | string[]>>>;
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
          <WorkHead back={{ href: "/work-projects", label: project.Many }} title={code} />
          <LoadingState />
        </>
      }
    >
      <One
        code={code}
        makesTemplates={mine.rights.includes("templates.manage")}
        look={{
          board: String(asked.board),
          view: viewOf(asked.view),
          show: filterOf(asked.show),
          page: pageOf(asked.page),
        }}
      />
    </Suspense>
  );
}

async function One({ code, look, makesTemplates }: { code: string; look: Look; makesTemplates: boolean }) {
  const [project, choices, budget] = await Promise.all([getProject(code), getChoices(), getProjectBudget(code)]);
  if (!project) return <NotFound home="/work-projects" />;
  const open = (project.boards.find((one) => one.id === look.board) ?? project.boards[0]!).id;
  const list = await getTasks({ ...look, project: project.id, board: open });
  return (
    <OneProject
      project={project}
      board={open}
      look={look}
      list={list}
      choices={choices}
      budget={budget}
      makesTemplates={makesTemplates}
    />
  );
}
