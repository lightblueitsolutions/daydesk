"use client";

import { useTerms } from "@/modules/words/context";
import { PageHead } from "@/ui/page";
import { ErrorState } from "@/ui/states";

export default function ProjectError({ error, retry }: { error: unknown; retry: () => void }) {
  const { project } = useTerms();
  return (
    <>
      <PageHead back={{ href: "/work-projects", label: project.Many }} title={project.One} />
      <ErrorState text={`Couldn't load this ${project.one}.`} error={error} retry={retry} />
    </>
  );
}
