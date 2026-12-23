"use client";

import { useState } from "react";
import { useTerms } from "@/modules/words/context";
import { Button, ButtonLink } from "@/ui/button";
import { Badge, Neutral } from "@/ui/marks";
import { Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { EmptyState } from "@/ui/states";
import { Table } from "@/ui/table";
import { ProjectBadge } from "./marks";
import { ProjectPopup } from "./project-popup";
import { nearDay, onAPage, type Choices, type ProjectLine, type ProjectsPage } from "./work";
import { WorkHead } from "./timer-parts";

/** `choices` is given to people who may create projects. The others can look at the templates. */
export function ProjectsHead({ choices }: { choices?: Choices }) {
  const { project, task } = useTerms();
  return (
    <WorkHead
      title={project.Many}
      description={`${project.One} → board → ${task.one} → subtask. A ${project.one} can sit under a parent ${project.one}; a ${task.one} can also stand alone.`}
      actions={
        <>
          <ButtonLink icon="layers" href="/work-templates">
            {choices ? "From template" : "Templates"}
          </ButtonLink>
          {choices && <NewProject choices={choices} />}
        </>
      }
    />
  );
}

export function NewProject({ choices, small }: { choices: Choices; small?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button look="main" small={small} icon={small ? undefined : "plus"} onClick={() => setOpen(true)}>
        {`New ${useTerms().project.one}`}
      </Button>
      {open && <ProjectPopup choices={choices} onClose={() => setOpen(false)} />}
    </>
  );
}

type Props = { list: ProjectsPage; page: number; today: string; choices?: Choices };

export function ProjectList({ list, page, today, choices }: Props) {
  const { project, team, task } = useTerms();
  if (!list.found)
    return (
      <EmptyState text={choices ? `No ${project.many} yet. Create one.` : `No ${project.many} yet.`}>
        {choices && <NewProject small choices={choices} />}
      </EmptyState>
    );
  return (
    <Panel title="All" flush>
      <Table
        rows={list.projects}
        rowKey={(one) => one.code}
        href={(one) => `/project-${one.code}`}
        empty="Nothing here."
        columns={[
          { head: "ID", cell: (one) => <span className="mono">{one.code}</span> },
          {
            head: "Name",
            cell: (one) => (
              <>
                {one.parent && <span className="subtle">{one.parent} ↳ </span>}
                {one.name}
              </>
            ),
          },
          ...(list.shows_clients ? [{ head: "Client", cell: (one: ProjectLine) => one.client ?? "—" }] : []),
          { head: "Owner", cell: (one) => one.owner },
          { head: team.One, cell: (one) => one.team ?? "—" },
          { head: "Boards", cell: (one) => one.boards, number: true },
          { head: task.Many, cell: (one) => one.tasks, number: true },
          {
            head: "Billable",
            cell: (one) => (one.is_billable ? <Badge kind="success">Yes</Badge> : <Neutral>No</Neutral>),
          },
          {
            head: "Status",
            cell: (one) => <ProjectBadge status={one.status} />,
          },
          { head: "Due", cell: (one) => <span className="mono">{nearDay(one.due_on, today)}</span> },
        ]}
      />
      <Pager
        page={page}
        size={onAPage}
        total={list.found}
        // words-ok: an address
        address={(other) => (other === 1 ? "/work-projects" : `/work-projects?page=${other}`)}
      />
    </Panel>
  );
}
