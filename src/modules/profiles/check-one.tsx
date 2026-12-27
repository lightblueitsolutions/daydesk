"use client";

import { useId, useState, useTransition } from "react";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { Panel } from "@/ui/page";
import { whatCounts, type Where } from "./actions";
import { entryWords, listName, placeName, verdictWords, type Decided, type WorkPlace } from "./list";
import type { Asking } from "./list-page";

const someone = "someone";

/** Asks what one app or website counts as at a counter, for a team, a person or a device, and answers in a sentence. */
export function CheckOne({ places, people, devices }: Asking & { places: WorkPlace[] }) {
  const words = useTerms();
  const boxes = useId();
  const areas = places.filter(({ kind }) => kind === "area");
  const teams = places.filter(({ kind }) => kind === "team");
  const [where, setWhere] = useState(places[0] ? `${places[0].kind}:${places[0].id}` : "everyone");
  const [who, setWho] = useState("");
  const [app, setApp] = useState("");
  const [answer, setAnswer] = useState<{ at: string; decided: Decided }>();
  const [problem, setProblem] = useState<string>();
  const [asking, start] = useTransition();

  const choices = [
    ...people.map(({ id, name, user_number }) => ({ label: `${name} · ${user_number}`, ask: { person: id } })),
    ...devices.map(({ id, number }) => ({ label: number, ask: { device: id } })),
  ];
  const place = (): { at: string; ask: Where } | undefined => {
    if (where === "everyone") return { at: "for the whole company", ask: { everyone: true } };
    if (where === someone) {
      const typed = who.trim().toLowerCase();
      const starts = typed ? choices.filter(({ label }) => label.toLowerCase().startsWith(typed)) : [];
      const found = starts.find(({ label }) => label.toLowerCase() === typed) ?? (starts.length === 1 && starts[0]);
      return found ? { at: `for ${found.label.replace(/ · .*$/, "")}`, ask: found.ask } : undefined;
    }
    const one = places.find(({ kind, id }) => `${kind}:${id}` === where);
    if (!one) return;
    return one.kind === "area"
      ? { at: `at ${placeName(one)}`, ask: { area: one.id } }
      : { at: `for ${one.name}`, ask: { team: one.id } };
  };
  const ask = () => {
    const found = place();
    setAnswer(undefined);
    if (!found) return setProblem("Pick a person or a device from the list.");
    if (!app.trim()) return setProblem("Type the name of an app or website.");
    setProblem(undefined);
    start(async () => {
      const decided = await whatCounts(found.ask, app).catch(() => undefined);
      start(() => (decided ? setAnswer({ at: found.at, decided }) : setProblem("Couldn't find out. Try again.")));
    });
  };
  const options = (some: WorkPlace[]) =>
    some.map((one) => (
      <option key={one.id} value={`${one.kind}:${one.id}`}>
        {placeName(one)}
      </option>
    ));

  return (
    <Panel title="Check one app">
      <form
        className="row"
        style={{ gap: 12, alignItems: "flex-end" }}
        onSubmit={(event) => {
          event.preventDefault();
          ask();
        }}
      >
        <div className="fld" style={{ flex: 1, minWidth: 180, margin: 0 }}>
          <label htmlFor={`${boxes}-where`}>Where</label>
          <select
            className="inp"
            id={`${boxes}-where`}
            value={where}
            onChange={(event) => {
              setWhere(event.target.value);
              setAnswer(undefined);
            }}
          >
            {areas.length > 0 && <optgroup label={words.area.Many}>{options(areas)}</optgroup>}
            {teams.length > 0 && <optgroup label={words.team.Many}>{options(teams)}</optgroup>}
            <option value={someone}>A person or a device</option>
            <option value="everyone">Whole company</option>
          </select>
        </div>
        {where === someone && (
          <div className="fld" style={{ flex: 1, minWidth: 180, margin: 0 }}>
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
              {choices.map(({ label }) => (
                <option key={label} value={label} />
              ))}
            </datalist>
          </div>
        )}
        <div className="fld" style={{ flex: 1, minWidth: 180, margin: 0 }}>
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
          {asking ? "Looking…" : "Check"}
        </Button>
      </form>
      {problem && (
        <p className="small problem" role="alert" style={{ marginTop: 8 }}>
          {problem}
        </p>
      )}
      {answer && (
        <p className="pf-say" role="status" style={{ marginTop: 12 }}>
          <Said {...answer} />
        </p>
      )}
    </Panel>
  );
}

function Said({ at, decided }: { at: string; decided: Decided }) {
  const { name, verdict, chain, device, of_devices } = decided;
  const decider = chain.find(({ decides }) => decides);
  if (!decider)
    return (
      <>
        Nobody has decided about <b>{name}</b> {at}, so it counts as neutral.
      </>
    );
  const by = decider.is_hidden
    ? "A profile that you don't see says so"
    : decider.list === null
      ? "The whole company's answer counts"
      : `The profile "${listName(decider.list)}" says so`;
  const isItself = decider.kind === "app" || decider.kind === "site";
  return (
    <>
      <b>{name}</b> is <b>{verdictWords[verdict].toLowerCase()}</b> {at}
      {device && !at.includes(device) && ` on ${device}`}. {by}
      {!isItself && `, because of ${entryWords(decider)}`}.
      {of_devices > 1 &&
        ` They use ${of_devices} devices. One with a profile of its own can say something else: check that device too.`}
    </>
  );
}
