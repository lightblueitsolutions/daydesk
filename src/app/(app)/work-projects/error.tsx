"use client";

import { useTerms } from "@/modules/words/context";
import { ProjectsHead } from "@/modules/work/projects";
import { ErrorState } from "@/ui/states";

export default function ProjectsError({ error, retry }: { error: unknown; retry: () => void }) {
  const { project } = useTerms();
  return (
    <>
      <ProjectsHead />
      <ErrorState text={`Couldn't load ${project.many}.`} error={error} retry={retry} />
    </>
  );
}
