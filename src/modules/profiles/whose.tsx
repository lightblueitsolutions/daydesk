"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { count } from "@/lib/formats";
import type { ScopeChoices } from "@/modules/scope/picker";
import type { ScopeItem } from "@/modules/scope/scope";
import { useTerms } from "@/modules/words/context";
import { Icon } from "@/ui/icon";
import { isSamePick, pickName, pickOf, picksOn, profileAddress, type OtherProfile, type WorkPlace } from "./list";

type Choice = { label: string; pick: ScopeItem };
const one = (kind: ScopeItem["kind"], id: string, label: string): ScopeItem => ({
  ...{ side: "include", kind, target_id: id, location_ids: null, places: null, label },
});

/** Everything that can be ticked one by one. */
export function useSingles(choices: ScopeChoices, places: WorkPlace[]) {
  const { location, area } = useTerms();
  const shown = new Set(places.map(({ id }) => id));
  const people = choices.people.map(({ id, name, user_number }): Choice => ({
    label: `${name} · ${user_number}`,
    pick: one("person", id, name),
  }));
  const devices = (choices.devices ?? []).map(({ id, number, more }): Choice => ({
    label: more ? `${number} · ${more}` : number,
    pick: one("device", id, number),
  }));
  const wider = choices.places.flatMap(({ id, name, areas }): Choice[] => [
    { label: `${name} · ${location.One}`, pick: one("location", id, name) },
    ...areas
      .filter((one) => !shown.has(one.id))
      .map((it) => ({ label: `${it.name} · ${area.One}, ${name}`, pick: one("area", it.id, `${name} › ${it.name}`) })),
  ]);
  return { people, devices, wider };
}

/** One box that finds a person, a device or a place by its name. Picking it from the list is enough. */
export function FindOne({ label, choices, add }: { label: string; choices: Choice[]; add: (pick: ScopeItem) => void }) {
  const box = useId();
  const [typed, setTyped] = useState("");
  return (
    <div className="fld" style={{ margin: 0, maxWidth: 420 }}>
      <label htmlFor={box}>{label}</label>
      <input
        className="inp"
        id={box}
        list={`${box}-list`}
        value={typed}
        autoComplete="off"
        placeholder="Start typing a name, then pick it"
        onChange={(event) => {
          const said = event.target.value.trim().toLowerCase();
          const found = choices.find((choice) => choice.label.toLowerCase() === said);
          if (found) add(found.pick);
          setTyped(found ? "" : event.target.value);
        }}
        // Someone who types and doesn't look at the list presses Enter.
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          const said = typed.trim().toLowerCase();
          const found = said ? choices.filter((choice) => choice.label.toLowerCase().startsWith(said)) : [];
          if (found.length !== 1) return;
          add(found[0]!.pick);
          setTyped("");
        }}
      />
      <datalist id={`${box}-list`}>
        {choices.map((choice) => (
          <option key={choice.label} value={choice.label} />
        ))}
      </datalist>
    </div>
  );
}

/** The first step: every counter, team or person that should have the same answers. */
export function Whose(props: {
  scope: ScopeItem[];
  saved: ScopeItem[];
  places: WorkPlace[];
  others: OtherProfile[];
  choices: ScopeChoices;
  change: (scope: ScopeItem[]) => void;
}) {
  const { scope, saved, places, others, choices, change } = props;
  const words = useTerms();
  const { area, team } = words;
  const singles = useSingles(choices, places);
  const picked = picksOn(scope, "include");
  const cards = places.map((place) => ({ place, pick: pickOf(place) }));
  const further = picked.filter((pick) => !cards.some((card) => isSamePick(card.pick, pick)));
  const flip = (pick: ScopeItem) =>
    change(
      picked.some((other) => isSamePick(other, pick))
        ? scope.filter((other) => other.side !== "include" || !isSamePick(other, pick))
        : [...scope, pick],
    );
  const card = (pick: ScopeItem, name: string, about: string) => {
    const isOn = picked.some((other) => isSamePick(other, pick));
    const isNew = !saved.some((other) => other.side === "include" && isSamePick(other, pick));
    const has = others.find((other) => picksOn(other.scope, "include").some((theirs) => isSamePick(theirs, pick)));
    return (
      <button
        key={`${pick.kind} ${pick.target_id} ${pick.location_ids?.join()}`}
        type="button"
        className={isOn ? "pf-card on" : "pf-card"}
        aria-pressed={isOn}
        onClick={() => flip(pick)}
      >
        <span className="pf-box">
          <Icon name="check" size={13} />
        </span>
        <b>{name}</b>
        <small>{about}</small>
        {has && (
          <small>
            {isOn ? (isNew ? "Moves here from" : "Also in") : "Has a profile:"} &quot;{has.name}&quot;
          </small>
        )}
      </button>
    );
  };
  const group = (kind: WorkPlace["kind"], title: string, about: string) => {
    const some = cards.filter(({ place }) => place.kind === kind);
    return (
      some.length > 0 && (
        <>
          <Title title={title} about={about} />
          <div className="pf-who">
            {some.map(({ place, pick }) =>
              card(
                pick,
                place.name,
                kind === "area"
                  ? `${place.location}, ${count(place.devices, "shared computer")}`
                  : count(place.people, "person", "people"),
              ),
            )}
          </div>
        </>
      )
    );
  };
  return (
    <div>
      {group("area", `Shared computers, by ${area.one}`, "Several people use them with one Windows login")}
      {group("team", team.Many, "People with a computer or a Windows login of their own")}
      <Title title="Only one" about="When one person, one computer or one place needs something different" />
      <div style={{ marginBottom: 8 }}>
        <FindOne
          label={`Person, device, ${words.location.one} or ${area.one}`}
          choices={[...singles.people, ...singles.devices, ...singles.wider]}
          add={(pick) => !picked.some((other) => isSamePick(other, pick)) && flip(pick)}
        />
      </div>
      <div className="pf-who">
        {further.map((pick) =>
          card(
            pick,
            pickName(pick, words),
            {
              ...{ person: "Person", device: "Device", team: team.One, all: "Everyone" },
              ...{ area: area.One, same_area: area.One, location: words.location.One },
            }[pick.kind],
          ),
        )}
      </div>
      <Title title="Everyone" about="Counts wherever nothing closer has an answer" />
      <div className="pf-who">
        {/* Another page: this one has no name and nobody to tick. */}
        <Link className="pf-card" href={profileAddress(null)}>
          <Icon name="globe" />
          <b>Whole company</b>
          <small>Open its answers</small>
        </Link>
      </div>
    </div>
  );
}

const Title = ({ title, about }: { title: string; about: string }) => (
  <>
    <h2 className="card-title">{title}</h2>
    <p className="small muted" style={{ margin: "2px 0 8px" }}>
      {about}
    </p>
  </>
);
