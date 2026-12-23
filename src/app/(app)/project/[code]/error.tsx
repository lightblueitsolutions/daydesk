"use client";

import { useTerms } from "@/modules/words/context";
import { ErrorState } from "@/ui/states";
import { WorkHead } from "@/modules/work/timer-parts";

export default function ProjectError({ error, retry }: { error: unknown; retry: () => void }) {
  const { project } = useTerms();
  return (
    <>
      <WorkHead back={{ href: "/work-projects", label: project.Many }} title={project.One} />
      <ErrorState text={`Couldn't load this ${project.one}.`} error={error} retry={retry} />
    </>
  );
}
