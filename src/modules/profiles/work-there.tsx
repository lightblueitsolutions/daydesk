"use client";

import { useDeferredValue, useId, useMemo, useState, type ReactNode } from "react";
import { duration } from "@/lib/formats";
import type { ScopeChoices } from "@/modules/scope/picker";
import type { ScopeItem } from "@/modules/scope/scope";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { Icon } from "@/ui/icon";
import { Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { AboutAnswers, AnswerButtons, AnswerRow } from "./answers";
import { categoryOf, entryFor, judge, keyOf, longestName, namedBy, type DraftEntry, type Named } from "./draft";
import {
  aboutKinds,
  isSamePick,
  listName,
  named,
  namesOnAPage,
  picksOn,
  pickName,
  sinces,
  sinceWords,
  verdictWords,
  type Category,
  type Entry,
  type Since,
  type UsedThere,
  type Verdict,
  type WorkPlace,
} from "./list";
import { guessFor, guessedKinds } from "./suggestions";
import { FindOne, useSingles } from "./whose";

export type Draft = {
  /** What was answered here, and what DayDesk suggests where that counts already. */
  entries: DraftEntry[];
  /** Suggestions in them: nobody has pressed anything yet. */
  suggested: Entry[];
  /** Suggestions that don't count, because this profile is in use. */
  offered: Entry[];
  added: Named[];
};
type Line = Named & { minutes: number; about: string; verdict: Verdict | null; isOpen: boolean; isExtra?: true };

/** Everything that was used there or has an answer, the longest used first. */
function linesOf(used: UsedThere, { entries, suggested, offered, added }: Draft, categories: Category[]): Line[] {
  const isIn = (list: Entry[], one: Pick<Entry, "kind" | "name">) => list.some((entry) => keyOf(entry) === keyOf(one));
  const rows = used.rows.map((row): Line => {
    const judged = judge(row, entries, categories);
    const { verdict, because, entry, by } = judged;
    const kind = row.kind === "site" ? categoryOf(row.name, categories) : undefined;
    const what = kind ?? guessFor(row).what;
    const why = () => {
      if (entry && isIn(suggested, entry))
        return entry.kind === "category"
          ? `${entry.name}, see the kinds of website below`
          : `${what}. Suggested by DayDesk`;
      if (entry?.kind === "category") return `${entry.name}, see the kinds of website below`;
      if (entry?.kind === "word") return `Because of names with "${entry.name}"`;
      if (entry && keyOf(entry) !== keyOf(row)) return `Because of your answer for ${entry.name}`;
      if (entry) return kind ? `${kind}. Your own answer for this one` : what;
      if (because === "rest") return `${what}. Follows "nobody has decided about" below`;
      const theirs = judged.by_company ? listName(null) : by ? `"${by}"` : "another profile";
      if (because === "wider")
        return `${verdictWords[verdict!]} for ${theirs}. Press an answer to say something else here`;
      if (because === "closer") return `${theirs} goes first for everyone who used it`;
      const offer = offered.find((one) => keyOf(one) === keyOf(row));
      return offer ? `${what}. DayDesk suggests ${verdictWords[offer.verdict].toLowerCase()}` : what;
    };
    return {
      ...{ kind: row.kind, name: row.name, minutes: row.minutes, about: why() },
      ...{ verdict, isOpen: verdict === null },
    };
  });
  const seen = new Set(rows.map(keyOf));
  const extra = (one: Named, verdict: Verdict | null): Line => {
    const by = used.rows.filter((row) => {
      const entry = entryFor(row, entries, categories);
      return entry && keyOf(entry) === keyOf(one);
    });
    const { what } = guessFor({ kind: one.kind === "site" ? "site" : "app", name: one.name });
    const about = by.length
      ? `Counts for ${named(
          by.map((row) => row.name),
          3,
        )}`
      : one.kind === "word"
        ? "Every app and website with this in its name"
        : what;
    return { ...one, about, minutes: 0, verdict, isOpen: verdict === null, isExtra: true };
  };
  const further = entries
    .filter((entry) => entry.kind !== "rest" && entry.kind !== "category" && !seen.has(keyOf(entry)))
    .map((entry) => extra(entry, entry.verdict));
  const typed = added
    .filter((one) => !seen.has(keyOf(one)) && !isIn(entries, one))
    .map((one) => ({ ...extra(one, null), about: "You added it" }));
  return [...typed, ...rows, ...further];
}

/** The second step: is it work here? */
export function WorkThere(props: {
  used: UsedThere;
  isLoading: boolean;
  draft: Draft;
  categories: Category[];
  where: string;
  readOnly: boolean;
  answer: (about: Named, verdict: Verdict) => void;
  takeAll: () => void;
  add: (one: Named) => void;
  /** Leads to the sheet, while nothing here is unsaved. */
  sheet?: ReactNode;
  children?: ReactNode;
}) {
  const { used, isLoading, draft, categories, where, readOnly, answer, takeAll } = props;
  const lines = useMemo(() => linesOf(used, draft, categories), [used, draft, categories]);
  const open = lines.filter((line) => line.isOpen);
  const [shown, setShown] = useState<"open" | "all">();
  const [find, setFind] = useState("");
  const [page, turn] = useState(1);
  /** Answered a moment ago. They stay in sight until someone looks at something else. */
  const [held, hold] = useState<ReadonlySet<string>>(new Set());
  const show = shown ?? (open.length && !readOnly ? "open" : "all");
  const wanted = useDeferredValue(find).trim().toLowerCase();
  const some = lines.filter(
    (line) => (show === "all" || line.isOpen || held.has(keyOf(line))) && line.name.toLowerCase().includes(wanted),
  );
  const at = Math.min(page, Math.max(1, Math.ceil(some.length / namesOnAPage)));
  const look = (next: "open" | "all") => {
    setShown(next);
    hold(new Set());
    turn(1);
  };
  const about = (kind: string) => {
    const own = draft.entries.find((entry) => entry.kind === "category" && entry.name === kind);
    const wider = used.kinds.find(({ name }) => name === kind)?.verdict ?? null;
    return { own: own?.verdict ?? null, wider };
  };
  return (
    <>
      <Panel
        title={`What is work ${where}?`}
        flush
        actions={<span className="small muted">What was used there in the last 30 days, longest first</span>}
      >
        <AboutAnswers />
        <div className="row" style={{ padding: "10px 12px", borderBottom: "1px solid var(--line)" }}>
          {(
            [
              ["open", `Needs your answer ${open.length}`],
              ["all", `Everything ${lines.length}`],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={show === value ? "chip on" : "chip"}
              aria-pressed={show === value}
              onClick={() => look(value)}
            >
              {label}
            </button>
          ))}
          <span className="sp" />
          {lines.length > namesOnAPage && (
            <input
              className="inp"
              type="search"
              style={{ width: 200 }}
              value={find}
              aria-label="Search"
              placeholder="Search"
              onChange={(event) => {
                setFind(event.target.value);
                turn(1);
              }}
            />
          )}
          {draft.offered.length > 0 && !readOnly && (
            <Button small icon="check" onClick={takeAll}>
              Take all {draft.offered.length} suggestions
            </Button>
          )}
          {props.sheet}
        </div>
        <div aria-busy={isLoading}>
          {some.slice((at - 1) * namesOnAPage, at * namesOnAPage).map((line) => (
            <AnswerRow
              key={keyOf(line)}
              icon={aboutKinds[line.kind][1]}
              name={line.kind === "word" ? `Names with "${line.name}"` : line.name}
              about={line.about}
              time={line.isExtra ? "not used yet" : duration(line.minutes)}
              isOpen={line.isOpen}
            >
              <AnswerButtons
                about={line.name}
                answer={line.verdict}
                readOnly={readOnly}
                choose={(verdict) => {
                  hold((now) => new Set([...now, keyOf(line)]));
                  answer(line, verdict);
                }}
              />
            </AnswerRow>
          ))}
          {!some.length && (
            <div className="empty" role="status">
              {isLoading ? (
                <p>Looking up what was used there…</p>
              ) : wanted ? (
                <p>Nothing with this name.</p>
              ) : lines.length ? (
                <>
                  <p>
                    <b>Nothing is waiting for an answer</b>
                  </p>
                  <p className="small">Look through &quot;Everything&quot; if you want to change an answer.</p>
                </>
              ) : (
                <>
                  <p>
                    <b>Nothing was used there in the last 30 days</b>
                  </p>
                  <p className="small">
                    {readOnly ? "It has no answers yet." : "Answer the kinds of website below, or add a name yourself."}
                  </p>
                </>
              )}
            </div>
          )}
        </div>
        <Pager page={at} size={namesOnAPage} total={some.length} turn={turn} />
      </Panel>
      <Panel
        title="Whole kinds of website at once"
        flush
        actions={<span className="small muted">Also counts for websites nobody has opened yet</span>}
      >
        {categories.map(({ name, sites }) => {
          const { own, wider } = about(name);
          const guess = guessedKinds[name];
          const more =
            !own && wider
              ? ` ${verdictWords[wider]} in a wider profile.`
              : !own && guess && draft.offered.some((one) => one.kind === "category" && one.name === name)
                ? ` DayDesk suggests ${verdictWords[guess].toLowerCase()}.`
                : "";
          return (
            <AnswerRow key={name} icon="layers" name={name} about={`${named(sites.slice(0, 4))} and others.${more}`}>
              <AnswerButtons
                about={name}
                answer={own ?? wider}
                readOnly={readOnly}
                choose={(verdict) => answer({ kind: "category", name }, verdict)}
              />
            </AnswerRow>
          );
        })}
      </Panel>
      {!readOnly && (
        <AddOne
          add={(one) => {
            props.add(one);
            hold((now) => new Set([...now, keyOf(one)]));
            setFind("");
            turn(1);
          }}
        />
      )}
      {props.children}
    </>
  );
}

function AddOne({ add }: { add: (one: Named) => void }) {
  const box = useId();
  const [problem, setProblem] = useState<string>();
  const [last, setLast] = useState<string>();
  return (
    <Panel title="Add something that isn't here">
      <form
        className="row"
        onSubmit={(event) => {
          event.preventDefault();
          // Read from the box itself: someone quick types before the page's scripts listen.
          const typed = event.currentTarget.elements.namedItem("name") as HTMLInputElement;
          const one = namedBy(typed.value);
          if (!one.name) return setProblem("Type a name first.");
          if (one.name.length > longestName) return setProblem(`That is too long. ${longestName} letters is the most.`);
          add(one);
          setProblem(undefined);
          typed.value = "";
          setLast(one.name);
        }}
      >
        <input
          className="inp"
          id={box}
          style={{ flex: 1, minWidth: 180 }}
          name="name"
          maxLength={300}
          autoComplete="off"
          aria-label="App or website"
          aria-describedby={`${box}-says`}
          aria-invalid={problem ? true : undefined}
          placeholder="For example tallysolutions.com or CorelDRAW"
        />
        <Button type="submit" icon="plus">
          Add
        </Button>
      </form>
      <p
        className={problem ? "small problem" : "small muted"}
        id={`${box}-says`}
        style={{ marginTop: 8 }}
        role={problem || last ? "status" : undefined}
      >
        {problem ??
          (last
            ? `${last} is at the top of the list now. Pick its answer there.`
            : "Type the name as you know it. DayDesk works out whether it is an app or a website.")}
      </p>
    </Panel>
  );
}

/** What few people need, with the usual answer picked already. */
export function MoreChoices(props: {
  rest: Verdict | null;
  setRest: (rest: Verdict | null) => void;
  scope: ScopeItem[];
  setScope: (scope: ScopeItem[]) => void;
  isCompany: boolean;
  since: Since;
  setSince: (since: Since) => void;
  choices: ScopeChoices;
  places: WorkPlace[];
}) {
  const { rest, setRest, scope, setScope, isCompany, since, setSince, choices, places } = props;
  const words = useTerms();
  const ids = useId();
  const singles = useSingles(choices, places);
  const left = picksOn(scope, "exclude");
  return (
    <details className="pf-more">
      <summary>More choices</summary>
      <div>
        <div className="fld" style={{ margin: "10px 0 12px", maxWidth: 420 }}>
          <label htmlFor={`${ids}-rest`}>An app or website that nobody has decided about</label>
          <select
            className="inp"
            id={`${ids}-rest`}
            value={rest ?? ""}
            onChange={(event) => setRest((event.target.value || null) as Verdict | null)}
          >
            <option value="">
              {isCompany
                ? "Counts as neutral, and is shown to me (usual)"
                : "Follows the whole company, or is neutral and shown to me (usual)"}
            </option>
            <option value="unproductive">Counts as unproductive</option>
            <option value="neutral">Counts as neutral, whatever others say</option>
            <option value="productive">Counts as productive</option>
          </select>
        </div>
        {!isCompany && (
          <div style={{ marginBottom: 12 }}>
            <FindOne
              label="Leave someone out: a person or a device"
              choices={[...singles.people, ...singles.devices]}
              add={(pick) =>
                !left.some((other) => isSamePick(other, pick)) && setScope([...scope, { ...pick, side: "exclude" }])
              }
            />
            {left.length > 0 && (
              <div className="row" style={{ marginTop: 8 }}>
                {left.map((pick) => (
                  <button
                    key={`${pick.kind} ${pick.target_id}`}
                    type="button"
                    className="chip on"
                    aria-label={`Take ${pickName(pick, words)} back in`}
                    onClick={() => setScope(scope.filter((other) => other !== pick))}
                  >
                    {pickName(pick, words)}
                    <Icon name="close" size={12} />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <SinceField since={since} setSince={setSince} />
      </div>
    </details>
  );
}

export function SinceField({ since, setSince }: { since: Since; setSince: (since: Since) => void }) {
  const box = useId();
  return (
    <div className="fld" style={{ margin: 0, maxWidth: 420 }}>
      <label htmlFor={box}>Past reports</label>
      <select className="inp" id={box} value={since} onChange={(event) => setSince(event.target.value as Since)}>
        {sinces.map((one) => (
          <option key={one} value={one}>
            {sinceWords[one][0]}
          </option>
        ))}
      </select>
      {since !== "today" && (
        <span className="hint">
          Reports that people have already seen can change. What was printed or sent by email stays as it was.
        </span>
      )}
    </div>
  );
}
