"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { count, duration } from "@/lib/formats";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { Popup } from "@/ui/dialog";
import type { SaveResult } from "@/ui/form";
import { Icon } from "@/ui/icon";
import { StatusMark } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { showToast } from "@/ui/toast";
import { saveLists, uploadSheet } from "./actions";
import { readList, readTabs } from "./file";
import {
  aboutKinds,
  problemLines,
  profilesPage,
  sheetAddress,
  verdicts,
  verdictWords,
  type Problem,
  type SheetRow,
  type Since,
  type Verdict,
} from "./list";
import type { FilledSheet } from "./sheet";
import { heads, jobsOf, mostColumns, nameInSheet, question, readFilled, type ReadColumn } from "./sheet-rows";
import { SinceField } from "./work-there";

type Read =
  | { kind: "filled"; columns: ReadColumn[]; unknown: string[] }
  | { kind: "list"; rows: SheetRow[] }
  | { kind: "done"; saved: string[]; problems: Problem[] };

const shownRows = 25;

/** The way through Excel: the sheet comes filled, and what is read of it is shown before anything is saved (S83). */
export function SheetPage({ sheet }: { sheet: FilledSheet }) {
  const { key, page, categories, choices, columns, rows } = sheet;
  const words = useTerms();
  const { area, team } = words;
  const router = useRouter();
  const box = useId();
  const file = useRef<HTMLInputElement>(null);
  const [read, setRead] = useState<Read>();
  const [problem, setProblem] = useState<string>();
  const [reading, start] = useTransition();
  const [moving, startMoving] = useTransition();
  const isOne = key !== "all";
  const answers = isOne ? [question] : columns.map(({ head }) => head);
  const all = [...heads, ...answers];

  const open = (chosen: File) =>
    start(async () => {
      setProblem(undefined);
      const found = await readTabs(chosen);
      if ("problem" in found) return start(() => setProblem(found.problem));
      const filled = readFilled(found.tabs, page, { words, categories, single: isOne ? key : undefined });
      const next = (): Read | string => {
        if (!filled) {
          const list = readList(found.tabs[0]?.cells ?? [], words);
          return "problem" in list ? list.problem : { kind: "list", rows: list.rows };
        }
        if (filled.columns.some((column) => column.answers.length || column.unclear.length))
          return { kind: "filled", ...filled };
        return filled.columns.length
          ? "There is no answer in this file yet. Fill in the yellow part."
          : `DayDesk can't tell which ${area.one} this file is for. Download the sheet again and fill it in.`;
      };
      const made = next();
      start(() => (typeof made === "string" ? setProblem(made) : setRead(made)));
    });

  return (
    <>
      <PageHead
        back={{ href: profilesPage, label: "Productivity Profiles" }}
        title="Fill it in Excel"
        description="The sheet comes with everything that was used and the answers that count there. Only the yellow part is for you."
        actions={
          <>
            {/* A plain link: this is a file, not a page. */}
            <a className="btn" href={`${profilesPage}/sheet?for=${encodeURIComponent(key)}`} download>
              <Icon name="download" />
              <span>Download the sheet</span>
            </a>
            <Button look="main" icon="upload" disabled={reading} onClick={() => file.current?.click()}>
              {reading ? "Reading…" : "Upload it"}
            </Button>
            <input
              ref={file}
              type="file"
              accept=".xlsx,.csv"
              aria-label="The filled sheet"
              hidden
              onChange={(event) => {
                const chosen = event.target.files?.[0];
                if (chosen) open(chosen);
                // The same file can be chosen again after it was corrected.
                event.target.value = "";
              }}
            />
          </>
        }
      />
      <div className="stack">
        {problem && (
          <div className="ban" role="alert">
            <StatusMark kind="warning" />
            <span className="sp">{problem}</span>
          </div>
        )}
        <div className="row" style={{ gap: 12, alignItems: "flex-end" }}>
          <div className="fld" style={{ margin: 0, width: 300, maxWidth: "100%" }}>
            <label htmlFor={box}>Sheet for</label>
            <select
              className="inp"
              id={box}
              value={key}
              disabled={moving}
              onChange={(event) => {
                const next = event.target.value;
                startMoving(() => router.replace(sheetAddress(next), { scroll: false }));
              }}
            >
              <option value="all">
                All {area.many} and {team.many}, side by side
              </option>
              {choices.map((choice) => (
                <option key={choice.key} value={choice.key}>
                  {choice.head}
                </option>
              ))}
            </select>
          </div>
          <p className="small muted" style={{ flex: 1, minWidth: 240 }}>
            {isOne
              ? "Nobody types whom it is for: the file already belongs here."
              : `One row for each app, one column for each ${area.one} and ${team.one}. A new one is one more column.`}
            {!isOne &&
              choices.length > mostColumns &&
              ` The first ${mostColumns} of ${choices.length} are in it. Pick the others one by one.`}
          </p>
        </div>
        <div className="card scroll" aria-busy={moving} tabIndex={0} role="group" aria-label="What is in the sheet">
          <table className="xl">
            <thead>
              <tr aria-hidden="true">
                <td className="c" />
                {all.map((head, n) => (
                  <td className="c" key={head}>
                    {letter(n)}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="c">1</td>
                {all.map((head, n) => (
                  <th key={head} className={n >= heads.length ? "fill" : undefined}>
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, shownRows).map((row, n) => (
                <tr key={`${row.kind} ${row.name}`}>
                  <td className="c">{n + 2}</td>
                  <td>{nameInSheet(row)}</td>
                  <td className="grey">{row.what}</td>
                  <td className="grey">{row.minutes ? duration(row.minutes) : "Not used yet"}</td>
                  {row.answers.map((answer, place) => (
                    <td className="fill" key={columns[place]!.key}>
                      {answer && verdictWords[answer]}
                    </td>
                  ))}
                </tr>
              ))}
              <tr>
                <td className="c">{Math.min(rows.length, shownRows) + 2}</td>
                <td className="grey" colSpan={heads.length}>
                  {rows.length > shownRows
                    ? `${count(rows.length - shownRows, "more row")} in the file. Below them you can type new names`
                    : "Type a new name here"}
                </td>
                {answers.map((head) => (
                  <td className="fill" key={head} />
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <Panel title="How it works">
          <ol style={{ margin: 0, paddingLeft: 20, lineHeight: "24px" }}>
            <li>Download the sheet. The answers so far are in it.</li>
            <li>
              In the yellow part, pick Productive, Neutral or Unproductive from the list in the cell. Leave it empty if
              you don&apos;t know yet.
            </li>
            <li>To add something, type its name in the first empty row.</li>
            <li>Upload the same file. You see what was read before anything is saved.</li>
          </ol>
        </Panel>
      </div>
      {read?.kind === "filled" && (
        <Filled
          read={read}
          sheet={sheet}
          onClose={() => setRead(undefined)}
          onSaved={() => router.push(profilesPage)}
        />
      )}
      {read?.kind === "list" && (
        <Older
          rows={read.rows}
          onClose={() => setRead(undefined)}
          onDone={(done) => setRead({ kind: "done", ...done })}
        />
      )}
      {read?.kind === "done" && <Saved {...read} onClose={() => setRead(undefined)} />}
    </>
  );
}

const letter = (n: number): string =>
  (n >= 26 ? letter(Math.floor(n / 26) - 1) : "") + String.fromCharCode(65 + (n % 26));

/** What DayDesk read, with a choice for each cell that isn't clear. */
function Filled(props: {
  read: Extract<Read, { kind: "filled" }>;
  sheet: FilledSheet;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { read, sheet, onClose, onSaved } = props;
  const { area, team } = useTerms();
  const [since, setSince] = useState<Since>("today");
  const [chosen, choose] = useState<Record<string, Verdict | "">>({});
  const [problem, setProblem] = useState<string>();
  const [saving, start] = useTransition();
  const unclear = read.columns.flatMap((column, at) =>
    column.unclear.map((cell) => ({ ...cell, at, key: `${at} ${cell.row}`, head: column.head })),
  );
  const columns = read.columns.map((column, at) => ({
    ...column,
    answers: [
      ...column.answers,
      ...unclear.flatMap(({ at: its, key, row, kind, name }) => {
        const verdict = chosen[key];
        return its === at && verdict ? [{ row, kind, name, verdict }] : [];
      }),
    ],
  }));
  const total = columns.reduce((sum, { answers }) => sum + answers.length, 0);
  const filled = columns.filter(({ answers }) => answers.length);
  const save = () =>
    start(async () => {
      setProblem(undefined);
      const result = await saveLists(jobsOf(columns, sheet.page, sheet.categories), since).catch((): SaveResult => ({
        ok: false,
        problem: "Couldn't save. Try again.",
      }));
      if (!result.ok) return start(() => setProblem(result.problem ?? "Couldn't save. Try again."));
      onSaved();
      showToast(result.done ?? "Saved");
    });
  return (
    <Popup title="What DayDesk read" onClose={() => !saving && onClose()}>
      <div className="bb" inert={saving}>
        {problem && (
          <div className="ban danger" role="alert" style={{ marginBottom: 12 }}>
            <StatusMark kind="danger" />
            <span className="sp">{problem}</span>
          </div>
        )}
        <p>
          {count(total, "answer")} {total === 1 ? "was" : "were"} read
          {read.columns.length === 1
            ? `, for ${read.columns[0]!.head}.`
            : `, for ${count(filled.length, `${area.one} or ${team.one}`, `${area.many} and ${team.many}`)}.`}
          {unclear.length > 0 &&
            ` ${unclear.length === 1 ? "One cell isn't" : `${unclear.length} cells aren't`} clear:`}
        </p>
        {read.columns.length > 1 && !unclear.length && (
          <ul className="small" style={{ margin: "8px 0 0", paddingLeft: 18 }}>
            {filled.slice(0, 12).map(({ head, answers }) => (
              <li key={head}>
                {head}: {count(answers.length, "answer")}
              </li>
            ))}
            {filled.length > 12 && <li>And {filled.length - 12} more</li>}
          </ul>
        )}
        {unclear.length > 0 && (
          <div
            className="scopebox"
            style={{ margin: "12px 0", padding: 0 }}
            tabIndex={0}
            role="group"
            aria-label="Cells that aren't clear"
          >
            {unclear.map(({ key, name, row, said, head, kind }) => (
              <div className="pf-row" key={key}>
                <Icon name={aboutKinds[kind ?? "app"][1]} />
                <div>
                  <b>{name}</b>
                  <small>
                    Row {row}
                    {read.columns.length > 1 && `, ${head},`} says &quot;{said}&quot;
                  </small>
                </div>
                <span />
                <select
                  className="inp"
                  style={{ width: 150 }}
                  aria-label={`${name}, ${head}`}
                  value={chosen[key] ?? ""}
                  onChange={(event) => choose({ ...chosen, [key]: event.target.value as Verdict | "" })}
                >
                  <option value="">Leave it out</option>
                  {verdicts.map((verdict) => (
                    <option key={verdict} value={verdict}>
                      {verdictWords[verdict]}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        )}
        {read.unknown.length > 0 && (
          <div className="ban" style={{ margin: "12px 0" }}>
            <StatusMark kind="warning" />
            <span className="sp">
              Left out, because nothing here has this name: {read.unknown.slice(0, 10).join(", ")}.
            </span>
          </div>
        )}
        <div style={{ marginTop: 12 }}>
          <SinceField since={since} setSince={setSince} />
        </div>
        <p className="small muted" style={{ marginTop: 12 }}>
          Nothing is saved before you press Save. Empty cells change nothing.
        </p>
      </div>
      <div className="bf">
        <Button disabled={saving} onClick={onClose}>
          Cancel
        </Button>
        <Button look="main" disabled={saving || !total} onClick={save}>
          {saving ? "Saving…" : `Save ${count(total, "answer")}`}
        </Button>
      </div>
    </Popup>
  );
}

/** A sheet from before 27 December 2026. What can be read of it is saved, and the other rows are named. */
function Older(props: {
  rows: SheetRow[];
  onClose: () => void;
  onDone: (done: { saved: string[]; problems: Problem[] }) => void;
}) {
  const { rows, onClose, onDone } = props;
  const [since, setSince] = useState<Since>("today");
  const [problem, setProblem] = useState<string>();
  const [saving, start] = useTransition();
  return (
    <Popup title="What DayDesk read" onClose={() => !saving && onClose()}>
      <div className="bb" inert={saving}>
        {problem && (
          <div className="ban danger" role="alert" style={{ marginBottom: 12 }}>
            <StatusMark kind="danger" />
            <span className="sp">{problem}</span>
          </div>
        )}
        <p style={{ marginBottom: 12 }}>
          This is a sheet of the older kind, with {count(rows.length, "row")}. DayDesk still reads it. It adds and
          changes answers, and never takes one away.
        </p>
        <SinceField since={since} setSince={setSince} />
      </div>
      <div className="bf">
        <Button disabled={saving} onClick={onClose}>
          Cancel
        </Button>
        <Button
          look="main"
          disabled={saving}
          onClick={() =>
            start(async () => {
              const answer = await uploadSheet(rows, since).catch(() => undefined);
              start(() => (answer?.ok ? onDone(answer) : setProblem(answer?.problem ?? "Couldn't save. Try again.")));
            })
          }
        >
          {saving ? "Saving…" : `Save ${count(rows.length, "row")}`}
        </Button>
      </div>
    </Popup>
  );
}

function Saved({ saved, problems, onClose }: Extract<Read, { kind: "done" }> & { onClose: () => void }) {
  const { rows, covers } = problemLines(problems, useTerms());
  return (
    <Popup title="What was saved" onClose={onClose}>
      <div className="bb">
        {saved.length > 0 && (
          <div className="ban info" role="status">
            <StatusMark kind="success" />
            <div className="sp">
              <b>Saved</b>
              {saved.map((line) => (
                <div key={line}>{line}</div>
              ))}
            </div>
          </div>
        )}
        <Lines title={saved.length ? "Not saved from these rows" : "Nothing was saved"} lines={rows} />
        <Lines
          title={`${saved.length ? "What is in it was saved. " : ""}"Applies to" couldn't be read in these rows`}
          lines={covers}
        />
        {problems.length > 0 && (
          <p className="note" style={{ marginTop: 12 }}>
            Correct these rows in your sheet and upload it again. What is saved already stays as it is.
          </p>
        )}
      </div>
      <div className="bf">
        <Button autoFocus onClick={onClose}>
          Close
        </Button>
      </div>
    </Popup>
  );
}

/** Rows that need another look. There can be many, so they scroll. */
const Lines = ({ title, lines }: { title: string; lines: string[] }) =>
  lines.length > 0 && (
    <div className="ban" role="alert" style={{ marginTop: 12 }}>
      <StatusMark kind="warning" />
      <div className="sp">
        <b>{title}</b>
        <div className="scopebox" tabIndex={0} role="group" aria-label={title}>
          {lines.map((line, place) => (
            <div key={place}>{line}</div>
          ))}
        </div>
      </div>
    </div>
  );
