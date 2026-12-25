"use client";

import { useId, useState, useTransition } from "react";
import type { ScopeChoices } from "@/modules/scope/picker";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { Tag } from "@/ui/marks";
import { Panel } from "@/ui/page";
import { Table } from "@/ui/table";
import { whoDecides } from "./actions";
import { GroupMark } from "./group-mark";
import { entryWords, levelWords, listName, verdictWords, type Decided } from "./list";

type Props = { people: ScopeChoices["people"]; devices: NonNullable<ScopeChoices["devices"]> };

/** Asks for one person or device which list decides about an app, and shows what each of the others says. */
export function Decides({ people, devices }: Props) {
  const levels = levelWords(useTerms());
  const boxes = useId();
  const [who, setWho] = useState("");
  const [app, setApp] = useState("");
  const [answer, setAnswer] = useState<{ who: string; decided: Decided }>();
  const [problem, setProblem] = useState<string>();
  const [asking, start] = useTransition();

  const choices = [
    ...people.map(({ id, name, user_number }) => ({ label: `${name} · ${user_number}`, person: id })),
    ...devices.map(({ id, number }) => ({ label: number, device: id })),
  ];
  const ask = () => {
    const typed = who.trim().toLowerCase();
    const starts = choices.filter(({ label }) => label.toLowerCase().startsWith(typed));
    const found = choices.find(({ label }) => label.toLowerCase() === typed) ?? (starts.length === 1 && starts[0]);
    setAnswer(undefined);
    if (!typed || !found) return setProblem("Pick a person or a device from the list.");
    if (!app.trim()) return setProblem("Type an app or a website.");
    setProblem(undefined);
    start(async () => {
      const decided = await whoDecides(found, app).catch(() => undefined);
      start(() => (decided ? setAnswer({ who: found.label, decided }) : setProblem("Couldn't find out. Try again.")));
    });
  };
  const decider = answer?.decided.chain.find(({ decides }) => decides);

  return (
    <Panel title="Which profile decides?">
      <form
        className="row"
        style={{ gap: 12, alignItems: "flex-end" }}
        onSubmit={(event) => {
          event.preventDefault();
          ask();
        }}
      >
        <div className="fld" style={{ flex: 1, minWidth: 200, margin: 0 }}>
          <label htmlFor={`${boxes}-who`}>Person or device</label>
          <input
            className="inp"
            id={`${boxes}-who`}
            list={`${boxes}-list`}
            value={who}
            autoComplete="off"
            placeholder="Start typing a name"
            onChange={(event) => setWho(event.target.value)}
          />
          <datalist id={`${boxes}-list`}>
            {choices.map((choice) => (
              <option key={choice.label} value={choice.label} />
            ))}
          </datalist>
        </div>
        <div className="fld" style={{ flex: 1, minWidth: 200, margin: 0 }}>
          <label htmlFor={`${boxes}-app`}>App or website</label>
          <input
            className="inp"
            id={`${boxes}-app`}
            value={app}
            maxLength={300}
            placeholder="youtube.com"
            onChange={(event) => setApp(event.target.value)}
          />
        </div>
        <Button type="submit" disabled={asking}>
          {asking ? "Looking…" : "Show"}
        </Button>
      </form>
      {problem && (
        <p className="small problem" role="alert" style={{ marginTop: 8 }}>
          {problem}
        </p>
      )}
      {answer && (
        <div className="stack" style={{ marginTop: 16, gap: 12 }}>
          <p role="status">
            <b>{answer.decided.name}</b> is <b>{verdictWords[answer.decided.verdict].toLowerCase()}</b> for {answer.who}
            {answer.decided.device && answer.decided.device !== answer.who && ` on ${answer.decided.device}`}.{" "}
            {decider
              ? `${decider.is_hidden ? "A profile that you don't see" : listName(decider.list)} decides, because of "${entryWords(decider)}".`
              : "No list says anything about it, and then it is neutral."}
            {answer.decided.of_devices > 1 &&
              ` ${answer.who.replace(/ · .*$/, "")} uses ${answer.decided.of_devices} devices. One with a profile of its own can say something else: ask for that device.`}
          </p>
          <Table
            rows={answer.decided.chain.map((said, place) => ({ ...said, place }))}
            rowKey={({ place }) => `${place}`}
            empty="No list yet."
            columns={[
              {
                head: "List",
                cell: ({ list, is_hidden, decides }) => (
                  <span>
                    {is_hidden ? "A profile that you don't see" : listName(list)} {decides && <Tag accent>Decides</Tag>}
                  </span>
                ),
              },
              { head: "Counts because of", cell: ({ level }) => levels[level] },
              {
                head: "Says",
                cell: ({ verdict }) =>
                  verdict ? <GroupMark verdict={verdict} /> : <span className="muted">Nothing about it</span>,
              },
              { head: "Entry", cell: (said) => (said.verdict ? entryWords(said) : "—") },
            ]}
          />
        </div>
      )}
    </Panel>
  );
}
