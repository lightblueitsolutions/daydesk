"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useOptimistic, useState, useTransition, type ReactNode } from "react";
import { RecordName } from "@/frame/record-name";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { FormPopup, TextField } from "@/ui/form";
import { Icon } from "@/ui/icon";
import { Panel } from "@/ui/page";
import { useSaving } from "@/ui/saving";
import { EmptyState } from "@/ui/states";
import { TabBar } from "@/ui/tabs";
import { archiveProject, deleteProject } from "./actions";
import type { ProjectBudget } from "./billing";
import { BudgetOnProject } from "./budgets";
import { ProjectPopup } from "./project-popup";
import { ExpectedOnProject } from "./expected";
import { Removable } from "./removable";
import { templateFromProject } from "./setup-actions";
import { NewTask } from "./task-popup";
import { TaskViews } from "./views";
import { nearDay, tasksAddress, type Choices, type Look, type Project, type TasksPage } from "./work";
import { IdlePanel, WorkHead } from "./timer-parts";

type Props = {
  project: Project;
  board: string;
  look: Look;
  list: TasksPage;
  choices: Choices;
  /** Whether the person's role makes templates. */
  makesTemplates?: boolean;
  /** For those who may read it. */
  budget?: ProjectBudget | null;
};

export function OneProject({ project, board, look, list, choices, makesTemplates, budget }: Props) {
  const router = useRouter();
  const terms = useTerms();
  const tabs = useId();
  const [open, setOpen] = useOptimistic(board);
  const [, start] = useTransition();
  const path = `/project-${project.code}`;
  const total = project.boards.reduce((sum, one) => sum + one.tasks, 0);
  // A new project with one board has nothing to choose from.
  const hasTabs = total > 0 || project.boards.length > 1;
  return (
    <>
      <RecordName name={project.name} />
      <Head project={project} board={board} choices={choices} makesTemplates={makesTemplates} />
      <div className="stack">
        {project.is_archived && <Archived project={project} />}
        {(budget || project.expected || project.idle_pause) && (
          <div className="grid g3">
            {budget && <BudgetOnProject project={project} about={budget} />}
            {project.expected && <ExpectedOnProject project={project} />}
            {project.idle_pause && (
              <IdlePanel
                title={`${terms.task.One} timer when device is idle`}
                kind="project"
                record={project}
                chosen={project.idle_pause}
                inherits="Company default"
                note={`Company default: ${project.company_pauses ? "pause" : "don't pause"}. ${terms.task.Many} can override this. ${terms.task.One} time only; worked time still follows monitoring.`}
                done={`Idle rule saved for ${project.code}`}
                mayEdit={project.may_edit && !project.is_archived}
              />
            )}
          </div>
        )}
        {project.children.length > 0 && (
          <Panel title={`Sub-${terms.project.many}`} flush>
            {project.children.map((child) => (
              <div className="li" key={child.code}>
                <span className="ic">
                  <Icon name="folder" size={14} />
                </span>
                <div className="bd">
                  <b>
                    <Link className="cover" href={`/project-${child.code}`}>
                      {child.name}
                    </Link>
                  </b>
                  <p className="mono">{child.code}</p>
                </div>
              </div>
            ))}
          </Panel>
        )}
        {hasTabs && (
          <TabBar
            id={tabs}
            label="Boards"
            tabs={project.boards.map((one) => [one.id, `${one.name} board`, one.tasks] as const)}
            open={open}
            choose={(next) =>
              start(() => {
                setOpen(next);
                router.replace(tasksAddress(path, { view: look.view, show: "all", board: next }), { scroll: false });
              })
            }
          />
        )}
        <div
          className="stack"
          role={hasTabs ? "tabpanel" : undefined}
          id={`${tabs}-panel`}
          aria-labelledby={hasTabs ? `${tabs}-${open}` : undefined}
        >
          {total > 0 ? (
            <TaskViews
              list={list}
              look={{ ...look, board }}
              place={{ path, project: project.id, firstBoard: project.boards[0]!.id }}
              choices={project.may_add ? choices : undefined}
            />
          ) : (
            <EmptyState text={`This ${terms.project.one} has no ${terms.task.many} yet.`}>
              {project.may_add && (
                <NewTask small label={`Add a ${terms.task.one}`} choices={choices} project={project.id} board={board} />
              )}
            </EmptyState>
          )}
        </div>
      </div>
    </>
  );
}

function Head({ project, board, choices, makesTemplates }: Omit<Props, "look" | "list">) {
  const terms = useTerms();
  const [open, setOpen] = useState<"edit" | "archive" | "template">();
  const { client, parent, team } = project;
  const { today } = choices;
  const about = [
    `Owner ${project.owner.name}`,
    team && `${terms.team.One} ${team.name}`,
    (project.start_on || project.due_on) && `${nearDay(project.start_on, today)} → ${nearDay(project.due_on, today)}`,
    project.is_billable ? "Billable" : "Not billable",
  ];
  return (
    <>
      <WorkHead
        back={{ href: "/work-projects", label: terms.project.Many }}
        over={
          <>
            <span className="mono">{project.code}</span>
            {parent && (
              <>
                {` · sub-${terms.project.one} of `}
                <Link href={`/project-${parent.code}`}>{parent.code}</Link>
              </>
            )}
            {client && ` · ${client.name}`}
          </>
        }
        title={project.name}
        description={about.filter(Boolean).join(" · ")}
        actions={
          <>
            {project.may_edit && !project.is_archived && (
              <>
                {makesTemplates && (
                  <Button icon="layers" onClick={() => setOpen("template")}>
                    Save as template
                  </Button>
                )}
                <Button icon="settings" onClick={() => setOpen("edit")}>
                  Edit
                </Button>
                <Button icon="folder" onClick={() => setOpen("archive")}>
                  Archive
                </Button>
              </>
            )}
            {project.may_add && (
              <NewTask label={`Add ${terms.task.one}`} choices={choices} project={project.id} board={board} />
            )}
          </>
        }
      />
      {open === "edit" && <ProjectPopup choices={choices} project={project} onClose={() => setOpen(undefined)} />}
      {open === "archive" && (
        <Deletable project={project} onClose={() => setOpen(undefined)}>
          {(remove) => (
            <FormPopup
              title={`Archive ${terms.project.one}?`}
              save={() => archiveProject(project.id, project.code, true)}
              saveLabel="Archive"
              done="Archived"
              aside={remove}
              onClose={() => setOpen(undefined)}
            >
              <p>{`It leaves the active lists and keeps all its ${terms.task.many} and history. You can bring it back at any time.`}</p>
            </FormPopup>
          )}
        </Deletable>
      )}
      {open === "template" && <TemplatePopup project={project} onClose={() => setOpen(undefined)} />}
    </>
  );
}

function TemplatePopup({ project, onClose }: { project: Project; onClose: () => void }) {
  const { task } = useTerms();
  const [id] = useState(() => crypto.randomUUID());
  return (
    <FormPopup
      title="Save as template"
      save={(typed) => templateFromProject(id, project, typed)}
      done="Template saved"
      onClose={onClose}
    >
      <TextField name="name" label="Template name" defaultValue={project.name} maxLength={120} />
      <p className="note">{`Saves boards, ${task.many}, estimates, day offsets and assignee roles.`}</p>
    </FormPopup>
  );
}

/** Archiving, with the way to delete for good beside it. */
function Deletable(props: { project: Project; onClose: () => void; children: (remove: ReactNode) => ReactNode }) {
  const { project, onClose, children } = props;
  const terms = useTerms();
  const router = useRouter();
  return (
    <Removable
      label="Delete"
      question={`Delete ${project.name}?`}
      says={`This deletes its boards, its ${terms.task.many}, and their comments, files and history. It can't be undone.`}
      remove={() => deleteProject(project.id)}
      done={`${terms.project.One} deleted`}
      onClose={onClose}
      onRemoved={() => router.push("/work-projects")}
    >
      {children}
    </Removable>
  );
}

function Archived({ project }: { project: Project }) {
  const terms = useTerms();
  const [saving, save] = useSaving();
  return (
    <div className="ban">
      <Icon name="folder" />
      <span className="sp">{`This ${terms.project.one} is archived.`}</span>
      {project.may_edit && (
        <Button
          small
          disabled={saving}
          onClick={() => save(() => archiveProject(project.id, project.code, false), "Brought back")}
        >
          Restore
        </Button>
      )}
    </div>
  );
}
