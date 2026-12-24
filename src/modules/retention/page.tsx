"use client";

import { unstable_rethrow } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { useModules } from "@/modules/me/modules";
import { useTerms } from "@/modules/words/context";
import { FormPopup, TextField } from "@/ui/form";
import { Icon } from "@/ui/icon";
import { StatusMark, Tag } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { useSaving } from "@/ui/saving";
import { Table } from "@/ui/table";
import { showToast } from "@/ui/toast";
import { askEffect, saveRetention } from "./actions";
import { kinds, lossWords, periodWords, rangeWords, type Effect, type Kept } from "./retention";

type About = (typeof kinds)[number];

/** A longer period is saved at once. A shorter one says first what it deletes. */
export function DataRetention({ months, mayChange }: { months: Kept; mayChange: boolean }) {
  const { project, task } = useTerms();
  const has = useModules();
  const [saving, save] = useSaving();
  const [asking, ask] = useTransition();
  const [shown, show] = useOptimistic(months, (now, changes: Partial<Kept>) => ({ ...now, ...changes }));
  const [shorter, setShorter] = useState<{ about: About; months: number; effect: Effect }>();

  const choose = (about: About, chosen: number) => {
    const { kind } = about;
    if (chosen >= months[kind])
      return save(
        () => saveRetention(kind, chosen),
        "Saved",
        () => show({ [kind]: chosen }),
      );
    ask(async () => {
      const problem = "Couldn't work out what would go. Try again.";
      try {
        const found = await askEffect(kind, chosen);
        if (found.ok) setShorter({ about, months: chosen, effect: found.answer });
        else showToast(found.problem ?? problem);
      } catch (error) {
        // Moving to the sign-in page also arrives here.
        unstable_rethrow(error);
        showToast(problem);
      }
    });
  };

  const rows = [
    ...kinds.map((about) => ({
      name: about.label,
      keep: mayChange ? (
        <select
          className="inp"
          style={{ width: "auto", height: 26 }}
          aria-label={`Keep ${about.label}`}
          value={shown[about.kind]}
          disabled={saving || asking}
          onChange={(event) => choose(about, Number(event.target.value))}
        >
          {about.choices.map((choice) => (
            <option key={choice} value={choice}>
              {periodWords(choice)}
            </option>
          ))}
        </select>
      ) : (
        <span className="mono">{periodWords(months[about.kind])}</span>
      ),
      allowed: <span className="small muted">{rangeWords(about.choices)}</span>,
    })),
    {
      name: "Audit trail",
      keep: (
        <>
          <span className="mono">5 years</span> <Tag>Fixed</Tag>
        </>
      ),
      allowed: <span className="small muted">5 years–5 years</span>,
    },
    ...(has.work
      ? [
          {
            name: `Work data (${project.many}, ${task.many}, timesheets, billing)`,
            keep: "Kept while you are a customer",
            allowed: "90 days after cancellation",
          },
        ]
      : []),
  ];
  return (
    <>
      <PageHead
        title="Data Retention"
        description="A rolling window per data type. Data older than the window deletes itself every night. Nobody deletes captured data by hand. Screenshot history length does not change the price."
      />
      <div className="stack">
        {!mayChange && (
          <div className="ban info">
            <Icon name="lock" />
            <span className="sp">
              Retention is a sensitive right your role doesn&apos;t have. You can see the settings only.
            </span>
          </div>
        )}
        <Panel title="Data types" flush>
          <Table
            columns={[
              { head: "Data type", cell: (row) => row.name },
              { head: "Keep for", cell: (row) => row.keep },
              { head: "Allowed", cell: (row) => row.allowed },
            ]}
            rows={rows}
            rowKey={(row) => row.name}
            empty="Nothing here yet."
          />
        </Panel>
      </div>
      {shorter && (
        <FormPopup
          title="Shorten retention?"
          save={(typed) => saveRetention(shorter.about.kind, shorter.months, String(typed.get("typed") ?? ""))}
          saveLabel="Shorten"
          done="Saved · older data deletes tonight"
          danger
          onClose={() => setShorter(undefined)}
        >
          <div className="ban danger" style={{ marginBottom: 12 }}>
            <StatusMark kind="danger" />
            <span className="sp">{lossWords(shorter.about, shorter.months, shorter.effect)}</span>
          </div>
          <TextField name="typed" label="Type DELETE to confirm" autoComplete="off" />
        </FormPopup>
      )}
    </>
  );
}
