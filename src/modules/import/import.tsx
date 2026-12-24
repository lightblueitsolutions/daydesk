"use client";

import { useRef, useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { count } from "@/lib/formats";
import { readCells } from "@/modules/profiles/file";
import { useModules } from "@/modules/me/modules";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { Icon } from "@/ui/icon";
import { Badge, StatusMark } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { Table } from "@/ui/table";
import { showToast } from "@/ui/toast";
import { importRows, previewRows } from "./actions";
import {
  aboutKinds,
  importedWords,
  importPage,
  problemWords,
  rowsFrom,
  type ImportRow,
  type Kind,
  type Preview,
  type Problem,
} from "./kinds";

export function ImportHead() {
  const { task } = useTerms();
  const { monitoring, work } = useModules();
  const what = ["Users", monitoring && "devices", work && task.many, monitoring && "app lists"].filter(Boolean);
  const last = what.pop();
  return (
    <PageHead
      title="Import from spreadsheet"
      description={`${what.join(", ")} and ${last}. Download the template, fill it, upload, check the row-by-row preview, then confirm.`}
    />
  );
}

export type Step =
  | { at: "start"; problem?: string }
  | { at: "preview"; kind: Kind; rows: ImportRow[]; preview: Preview; problem?: string }
  | { at: "done"; kind: Kind; words: string; skipped: ImportRow[]; problems: Problem[] };

const rowsAtOnce = 50;

/** `first` shows a later step at once. Only the made-up pages use it. */
export function ImportSteps({ kinds, first = { at: "start" } }: { kinds: Kind[]; first?: Step }) {
  const about = aboutKinds(useTerms(), useModules());
  const [kind, setKind] = useState(kinds[0]!);
  const [step, setStep] = useState<Step>(first);
  const [busy, start] = useTransition();
  const file = useRef<HTMLInputElement>(null);
  const again = () => setStep({ at: "start" });

  const work = (doing: () => Promise<Step>, lost: (problem: string) => Step) =>
    start(async () => {
      const next = await doing().catch((error) => {
        // Moving to the sign-in page also arrives here.
        unstable_rethrow(error);
        return lost("Couldn't reach DayDesk. Check your connection and try again.");
      });
      start(() => setStep(next));
    });

  const choose = (chosen: File) =>
    work(
      async () => {
        const read = await readCells(chosen);
        const found = "problem" in read ? read : rowsFrom(read.cells, about[kind]);
        if ("problem" in found) return { at: "start", problem: found.problem };
        const tried = await previewRows(kind, found.rows);
        return tried.ok
          ? { at: "preview", kind, rows: found.rows, preview: tried.preview }
          : { at: "start", problem: tried.problem };
      },
      (problem) => ({ at: "start", problem }),
    );

  const confirm = (shown: Extract<Step, { at: "preview" }>) =>
    work(
      async () => {
        const done = await importRows({ ...shown.preview, kind: shown.kind });
        if (!done.ok) return { ...shown, problem: done.problem };
        showToast(`${count(done.good, "row")} imported`);
        const bad = new Set(done.problems.map(({ row }) => row));
        return {
          at: "done",
          kind: shown.kind,
          words: importedWords(shown.kind, done.good, bad.size, about[shown.kind]),
          skipped: shown.rows.filter(({ row }) => bad.has(row)),
          problems: done.problems,
        };
      },
      (problem) => ({ ...shown, problem }),
    );

  return (
    <div className="stack">
      <div className="grid g4">
        {kinds.map((one) => (
          <Panel title={about[one].title} key={one}>
            <p className="small muted" style={{ marginBottom: 8 }}>
              {about[one].about}
            </p>
            {/* A file, so the browser fetches it by itself. */}
            <a className="btn sm" href={`${importPage}/template?kind=${one}`} download>
              <Icon name="download" />
              <span>
                Template<span className="sr">{` for ${about[one].title}`}</span>
              </span>
            </a>
          </Panel>
        ))}
      </div>
      <Panel title="Upload">
        {step.at !== "done" && step.problem && (
          <div className="ban danger" role="alert" style={{ marginBottom: 12 }}>
            <StatusMark kind="danger" />
            <span className="sp">{step.problem}</span>
          </div>
        )}
        {step.at === "start" && (
          <div className="row">
            <select
              className="inp"
              style={{ width: 160 }}
              aria-label="What is in the spreadsheet"
              value={kind}
              disabled={busy}
              onChange={(event) => setKind(event.target.value as Kind)}
            >
              {kinds.map((one) => (
                <option value={one} key={one}>
                  {about[one].title}
                </option>
              ))}
            </select>
            <Button look="main" icon="upload" disabled={busy} onClick={() => file.current?.click()}>
              {busy ? "Checking the rows…" : "Choose a filled spreadsheet"}
            </Button>
            <input
              ref={file}
              type="file"
              hidden
              accept=".xlsx,.csv"
              aria-label="Filled spreadsheet"
              onChange={(event) => {
                const chosen = event.target.files?.[0];
                // So that the same file can be chosen again after it was corrected.
                event.target.value = "";
                if (chosen) choose(chosen);
              }}
            />
          </div>
        )}
        {step.at === "preview" && (
          <PreviewOf step={step} busy={busy} again={again} confirm={() => confirm(step)} key={step.preview.id} />
        )}
        {step.at === "done" && (
          <>
            <div className="ban" role="status">
              <Icon name="check" />
              <span>{step.words}</span>
            </div>
            {step.skipped.length > 0 && <Rows rows={step.skipped} kind={step.kind} problems={step.problems} />}
            <div className="row" style={{ marginTop: 12 }}>
              <Button onClick={again}>Import more</Button>
            </div>
          </>
        )}
      </Panel>
    </div>
  );
}

function PreviewOf(props: {
  step: Extract<Step, { at: "preview" }>;
  busy: boolean;
  again: () => void;
  confirm: () => void;
}) {
  const { rows, kind, preview } = props.step;
  const refused = new Set(preview.problems.map(({ row }) => row));
  // What has to be done comes first.
  const all = [...rows.filter(({ row }) => refused.has(row)), ...rows.filter(({ row }) => !refused.has(row))];
  const bad = refused.size;
  const good = `${preview.good} good ${preview.good === 1 ? "row" : "rows"}`;
  return (
    <>
      <div className="ban" role="status">
        {bad ? <Icon name="warning" /> : <Icon name="check" />}
        <span className="sp">
          {bad ? (
            <>
              <b>{`${count(bad, "row")} ${bad === 1 ? "has a problem" : "have problems"}.`}</b>{" "}
              {preview.good
                ? `Fix ${bad === 1 ? "it" : "them"} and upload again, or import only the ${good}.`
                : `Fix ${bad === 1 ? "it" : "them"} and upload again.`}
            </>
          ) : (
            <b>{preview.good === 1 ? "The row is good." : `All ${preview.good} rows are good.`}</b>
          )}
        </span>
      </div>
      <Rows rows={all} kind={kind} problems={preview.problems} />
      <div className="row" style={{ marginTop: 12 }}>
        <Button onClick={props.again} disabled={props.busy}>
          Upload again
        </Button>
        {preview.good > 0 && (
          <Button look="main" onClick={props.confirm} disabled={props.busy}>
            {props.busy ? "Importing…" : `Import ${good}`}
          </Button>
        )}
      </div>
    </>
  );
}

/** Rows of the file with what is wrong with each, 50 at first. */
function Rows({ rows, kind, problems }: { rows: ImportRow[]; kind: Kind; problems: Problem[] }) {
  const about = aboutKinds(useTerms(), useModules())[kind];
  const [shown, setShown] = useState(rowsAtOnce);
  const why = new Map(problems.map((one) => [one.row, one.why]));
  const head = (key: string) => about.columns.find((column) => column.key === key)!.head;
  return (
    <>
      <div style={{ marginTop: 12 }}>
        <Table
          rows={rows.slice(0, shown)}
          rowKey={({ row }) => `${row}`}
          empty="Nothing here."
          columns={[
            { head: "Row", number: true, cell: ({ row }) => row },
            ...about.shown.map((key) => ({
              head: head(key),
              cell: (row: ImportRow) => row[key] ?? "—",
              wrap: true,
            })),
            {
              head: "Problem",
              wrap: true,
              cell: (row) => {
                const problem = why.get(row.row);
                return problem ? (
                  <Badge kind="danger">{problemWords(problem, row, about)}</Badge>
                ) : (
                  <Badge kind="success">OK</Badge>
                );
              },
            },
          ]}
        />
      </div>
      {rows.length > shown && (
        <div style={{ marginTop: 12 }}>
          <Button small onClick={() => setShown(shown + rowsAtOnce)}>
            {`Show ${Math.min(rowsAtOnce, rows.length - shown)} more of ${rows.length}`}
          </Button>
        </div>
      )}
    </>
  );
}
