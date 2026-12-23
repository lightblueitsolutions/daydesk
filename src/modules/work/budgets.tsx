"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { duration, money } from "@/lib/formats";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { FormPopup, TextField } from "@/ui/form";
import { Badge } from "@/ui/marks";
import { Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { EmptyState } from "@/ui/states";
import { Table } from "@/ui/table";
import { saveBudget } from "./billing-actions";
import {
  budgetHours,
  budgetLook,
  budgetsAddress,
  signOf,
  spentWords,
  usedHours,
  type BudgetLine,
  type BudgetsPage,
  type ProjectBudget,
} from "./billing";
import { WorkHead } from "./timer-parts";
import { minutesToHours, nearDay, onAPage, type Project } from "./work";

export function BudgetsHead({ isTeam }: { isTeam?: boolean }) {
  const { project, team } = useTerms();
  return (
    <WorkHead
      title="Budgets"
      description={`Budgets in hours or money, with burn-down and an over-budget alert.${isTeam ? ` Managers see their ${team.one}'s ${project.many} only.` : ""}`}
    />
  );
}

export function Budgets({ list, page }: { list: BudgetsPage; page: number }) {
  const { project } = useTerms();
  if (!list.found)
    return <EmptyState text={list.is_team ? `No budgets in the ${project.many} that you see.` : "No budgets set."} />;
  return (
    <div className="stack">
      <Panel title="Burn-down" flush>
        <Table
          rows={list.projects}
          rowKey={(line) => line.code}
          href={(line) => `/project-${line.code}`}
          empty="Nothing here."
          columns={[
            {
              head: project.One,
              cell: (line) => (
                <>
                  <span className="mono">{line.code}</span> {line.name}
                </>
              ),
            },
            { head: "Hours used", number: true, cell: usedHours },
            { head: "Budget", number: true, cell: ({ budget_min }) => (budget_min ? budgetHours(budget_min) : "—") },
            { head: "", about: "Share of the budget", cell: (line) => <Bar line={line} /> },
            { head: "Money budget", number: true, cell: (line) => <Money line={line} currency={list.currency} /> },
            {
              head: "Status",
              cell: (line) => {
                const look = budgetLook(line);
                return look ? <Badge kind={look.mark}>{look.words}</Badge> : "—";
              },
            },
          ]}
        />
        <Pager page={page} size={onAPage} total={list.found} address={(other) => budgetsAddress({ page: other })} />
      </Panel>
      {list.weeks && <Weeks list={list} weeks={list.weeks} page={page} />}
    </div>
  );
}

function Bar({ line }: { line: BudgetLine }) {
  const look = budgetLook(line);
  if (!look) return "—";
  return (
    <div className="bar" style={{ minWidth: 140 }}>
      <span style={{ width: `${look.percent}%`, background: look.colour }} />
    </div>
  );
}

function Money({ line, currency }: { line: BudgetLine; currency: string }) {
  if (!line.budget_amount) return "—";
  return (
    <div>
      {money(line.budget_amount, currency)}
      {spentWords(line, currency).map((words) => (
        <div className="mini" key={words}>
          {words}
        </div>
      ))}
    </div>
  );
}

function Weeks({ list, weeks, page }: { list: BudgetsPage; weeks: NonNullable<BudgetsPage["weeks"]>; page: number }) {
  const { project } = useTerms();
  const router = useRouter();
  const [shown, show] = useOptimistic(weeks.code);
  const [, start] = useTransition();
  // The chosen one can be on another page of the list.
  const codes = [...new Set([...list.projects.map(({ code }) => code), weeks.code])];
  const most = Math.max(...weeks.minutes.map(({ minutes }) => minutes));
  return (
    <Panel
      title={`${weeks.code} ${weeks.name} · hours by week`}
      actions={
        codes.length > 1 && (
          <select
            className="inp"
            style={{ width: "auto" }}
            aria-label={project.One}
            value={shown}
            onChange={({ target }) =>
              start(() => {
                show(target.value);
                router.push(budgetsAddress({ page, chosen: target.value }), { scroll: false });
              })
            }
          >
            {codes.map((code) => (
              <option key={code}>{code}</option>
            ))}
          </select>
        )
      }
    >
      {!most && <p className="muted small">No time in these weeks.</p>}
      <div className="cols" hidden={!most}>
        {weeks.minutes.map(({ week, minutes }, place) => (
          <div
            className="c"
            key={week}
            role="img"
            title={duration(minutes)}
            aria-label={`Week from ${nearDay(week, list.today)}, ${duration(minutes)}`}
          >
            <span
              style={{
                height: `${(minutes / most) * 100}%`,
                background: `var(--chart-${place === weeks.minutes.length - 1 ? 1 : 2})`,
              }}
            />
          </div>
        ))}
      </div>
      <div className="colx" aria-hidden="true" hidden={!most}>
        {weeks.minutes.map(({ week }) => (
          <span key={week}>{nearDay(week, list.today)}</span>
        ))}
      </div>
    </Panel>
  );
}

/** The budget of one project, on its own page. */
export function BudgetOnProject({ project, about }: { project: Project; about: ProjectBudget }) {
  const [open, setOpen] = useState(false);
  const { budget, currency } = about;
  const look = budget && budgetLook(budget);
  const spent = budget?.budget_amount ? spentWords(budget, currency) : [];
  return (
    <Panel
      title="Budget"
      actions={
        <>
          {about.may_edit && (
            <Button look="quiet" small onClick={() => setOpen(true)}>
              {budget ? "Change" : "Set"}
            </Button>
          )}
          <Link href="/work-budgets" className="small">
            Burn-down
          </Link>
        </>
      }
    >
      {budget ? (
        <>
          <div className="metric-sm">
            {usedHours(budget)}
            {budget.budget_min && <span className="small muted">{` of ${budgetHours(budget.budget_min)}`}</span>}
          </div>
          {look && (
            <div className="bar" style={{ margin: "8px 0" }}>
              <span style={{ width: `${look.percent}%`, background: look.colour }} />
            </div>
          )}
          {budget.budget_amount && (
            <span className="small muted">
              {`${money(budget.budget_amount, currency)} money budget`}
              {spent.map((words) => ` · ${words}`)}
            </span>
          )}
          {/* The hours above say how far it is, unless the money is further. */}
          {look && (look.mark !== "success" || !budget.budget_min) && (
            <div style={{ marginTop: 8 }}>
              <Badge kind={look.mark}>{look.words}</Badge>
            </div>
          )}
        </>
      ) : (
        <span className="muted small">No budget set.</span>
      )}
      {open && (
        <FormPopup
          title="Budget"
          save={(typed) => saveBudget(project, typed)}
          done="Saved"
          onClose={() => setOpen(false)}
        >
          <div className="grid g2">
            <TextField
              name="hours"
              label="Hours"
              inputMode="decimal"
              defaultValue={minutesToHours(budget?.budget_min ?? null)}
              placeholder="e.g. 120"
              maxLength={20}
            />
            <TextField
              name="amount"
              label={`Money (${signOf(currency)})`}
              inputMode="decimal"
              defaultValue={budget?.budget_amount ?? ""}
              placeholder="e.g. 240000"
              maxLength={20}
            />
          </div>
          <p className="note">
            In hours, in money or both. Leave both empty to take the budget away. The ones before it are kept.
          </p>
        </FormPopup>
      )}
    </Panel>
  );
}
