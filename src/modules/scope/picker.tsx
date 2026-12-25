"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { modeWords } from "@/modules/activity/day";
import type { Place } from "@/modules/places/data";
import type { Team } from "@/modules/teams/data";
import { useModules } from "@/modules/me/modules";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { useMistake } from "@/ui/form";
import { Icon, type IconName } from "@/ui/icon";
import { StatusMark } from "@/ui/marks";
import { Avatar } from "@/ui/people";
import { showToast } from "@/ui/toast";
import { previewScope } from "./actions";
import { itemWords, itemsToSend, type Kind, type ScopeItem, type ScopePreview, type Side } from "./scope";

/** What there is to pick from: only what the person who picks sees. */
export type ScopeChoices = {
  places: Pick<Place, "id" | "name" | "city" | "areas">[];
  teams: Pick<Team, "id" | "name" | "locations">[];
  people: { id: string; name: string; user_number: string; location: string; area: string }[];
  /** Only for something that can be for a device too, such as a productivity profile. */
  devices?: { id: string; number: string; more: string }[];
};
type Preview = (items: ScopeItem[]) => Promise<ScopePreview | undefined>;

type Props = {
  /** The box it fills in the form around it. */
  name: string;
  start: ScopeItem[];
  choices: ScopeChoices;
  note?: string;
  readOnly?: boolean;
  /** Counts whom it covers. Only for people who may change a scope. */
  counted: boolean;
  /** For rules: counts monitored people only. */
  monitored?: boolean;
  /** Counts in a way of its own, for something that can be for a device too. */
  preview?: Preview;
  onCounted?: (preview?: ScopePreview) => void;
  /** Outside a form: what is picked now, and whether something is ticked and not added yet. */
  onChange?: (items: ScopeItem[]) => void;
  onWaiting?: (waiting: boolean) => void;
};

const icons: Record<Kind, IconName> = {
  all: "globe",
  location: "building",
  area: "layers",
  same_area: "layers",
  team: "users",
  device: "screen",
  person: "user",
};

/** The one scope picker (03-screens.md section 9.1): what to include, and what to leave out of it. */
export function ScopePicker(props: Props) {
  const { name, start, choices, note, readOnly, counted, monitored = false } = props;
  const terms = useTerms();
  const [items, setItems] = useState(start);
  const [adding, setAdding] = useState<Side>();
  const [waiting, showWaiting] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const mistake = useMistake(name);

  const setWaiting = (now: boolean) => {
    showWaiting(now);
    props.onWaiting?.(now);
  };
  const change = (next: ScopeItem[]) => {
    setItems(next);
    props.onChange?.(next);
    // The form then knows that there is something to save.
    box.current?.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const open = (side?: Side) => {
    setAdding(side);
    setWaiting(false);
  };

  const side = (one: Side) => (
    <>
      <div className="sc-row">
        <span className="sc-lab">{one === "include" ? "Include" : "Except"}</span>
        <div className="sc-chips">
          {items.every((item) => item.side !== one) && (
            <span className="small muted">{one === "include" ? "Nobody yet" : "No one"}</span>
          )}
          {items.map(
            (item, place) =>
              item.side === one && (
                <span className={one === "include" ? "sc-chip inc" : "sc-chip exc"} key={JSON.stringify(item)}>
                  <Icon name={icons[item.kind]} size={12} />
                  {itemWords(item, terms)}
                  {!readOnly && (
                    <button
                      type="button"
                      aria-label={`Remove ${itemWords(item, terms)}`}
                      onClick={() => change(items.filter((_, at) => at !== place))}
                    >
                      <Icon name="close" size={12} />
                    </button>
                  )}
                </span>
              ),
          )}
          {!readOnly && (
            <Button
              small
              look="quiet"
              icon="plus"
              aria-label={one === "include" ? "Add someone to include" : "Add someone to leave out"}
              aria-expanded={adding === one}
              onClick={() => open(adding === one ? undefined : one)}
            >
              Add
            </Button>
          )}
        </div>
      </div>
      {adding === one && !readOnly && (
        <Adder
          key={one}
          side={one}
          choices={choices}
          onPick={setWaiting}
          onCancel={() => open()}
          onAdd={(picked) => {
            const have = new Set(items.map((item) => JSON.stringify(itemsToSend([item]))));
            change([...items, ...picked.filter((item) => !have.has(JSON.stringify(itemsToSend([item]))))]);
            open();
          }}
        />
      )}
    </>
  );

  return (
    <>
      <div className="scope">
        <input ref={box} type="hidden" name={name} value={JSON.stringify(itemsToSend(items))} />
        {waiting && <input type="hidden" name={`${name}_waiting`} value={adding} />}
        {side("include")}
        {side("exclude")}
        {counted && (
          <Covered
            items={items}
            note={note}
            monitored={monitored}
            preview={props.preview}
            onCounted={props.onCounted}
          />
        )}
      </div>
      {mistake && (
        <p className="small problem" role="alert" style={{ marginTop: 6 }}>
          {mistake}
        </p>
      )}
    </>
  );
}

/** How many people and devices that is, and who they are. */
function Covered(props: Pick<Props, "note" | "preview" | "onCounted"> & { items: ScopeItem[]; monitored: boolean }) {
  const { items, note, monitored, preview, onCounted } = props;
  const nobody = !items.some((item) => item.side === "include");
  const asked = JSON.stringify(itemsToSend(items));
  const [answer, setAnswer] = useState<{ asked: string; preview?: ScopePreview }>();
  const [listed, setListed] = useState(false);
  useEffect(() => {
    if (nobody) return;
    let late = false;
    void (preview ? preview(JSON.parse(asked)) : previewScope(JSON.parse(asked), monitored))
      .catch(() => undefined)
      .then((preview) => {
        if (late) return;
        setAnswer({ asked, preview });
        onCounted?.(preview);
      });
    return () => {
      late = true;
    };
  }, [asked, nobody, monitored, preview, onCounted]);

  const known = nobody ? { people: [], devices: 0 } : answer?.asked === asked ? answer.preview : undefined;
  const people = known?.people ?? [];
  const { monitoring } = useModules();
  return (
    <>
      <div className="sc-res">
        <StatusMark kind={people.length || ((preview || monitored) && known?.devices) ? "success" : "offline"} />
        <b role="status">
          {known ? (
            <>
              Applies to <span className="mono">{people.length}</span> {people.length === 1 ? "person" : "people"}
              {monitoring && (
                <>
                  {/* Counted in a way of its own these are devices whoever sits at them, not those of the people. */}{" "}
                  {preview ? "and" : "on"} <span className="mono">{known.devices}</span>{" "}
                  {known.devices === 1 ? "device" : "devices"}
                </>
              )}
            </>
          ) : answer?.asked === asked ? (
            "Couldn't count them just now"
          ) : (
            "Counting…"
          )}
        </b>
        {note && <span className="small muted">· {note}</span>}
        <span className="sp" />
        <Button small look="quiet" aria-expanded={listed} onClick={() => setListed(!listed)}>
          {listed ? "Hide list" : "See list"}
        </Button>
      </div>
      {listed && (
        <div className="sc-list" tabIndex={0} role="group" aria-label="Who it applies to">
          {people.map((person) => (
            <span key={person.id}>
              <Avatar name={person.name} /> {person.name}{" "}
              <small className="subtle">
                {person.location}
                {monitoring && ` · ${person.mode ? modeWords[person.mode] : "Not monitored"}`}
              </small>
            </span>
          ))}
          {known && !people.length && (
            <span className="small muted">
              {preview && known.devices ? "Only devices, whoever sits at them." : "Nobody matches."}
            </span>
          )}
        </div>
      )}
    </>
  );
}

type Choice = { key: string; label: string; more?: string; item: Omit<ScopeItem, "side"> };
type Heading = { heading: string; choices: Choice[] };

const pick = (kind: Kind, target_id: string | null, label: string | null) => ({
  kind,
  target_id,
  label,
  location_ids: null,
  places: null,
});

/** The lists to tick from. What is ticked stays ticked from one list to the next. */
function Adder(props: {
  side: Side;
  choices: ScopeChoices;
  onPick: (any: boolean) => void;
  onAdd: (picked: ScopeItem[]) => void;
  onCancel: () => void;
}) {
  const { places, teams, people, devices } = props.choices;
  const { location, area, team } = useTerms();
  const [tab, setTab] = useState<Kind>(props.side === "include" ? "all" : "location");
  const [picked, setPicked] = useState<Choice[]>([]);
  const [asked, setAsked] = useState("");

  const find = asked.trim().toLowerCase();
  const search = (label: string) => (
    <input
      className="inp"
      placeholder={label}
      aria-label={label}
      style={{ marginBottom: 6 }}
      value={asked}
      onChange={(event) => setAsked(event.target.value)}
      // Enter would send the form around it.
      onKeyDown={(event) => event.key === "Enter" && event.preventDefault()}
    />
  );
  const lists: Record<Kind, () => Heading[]> = {
    all: () => [{ heading: "", choices: [{ key: "all", label: "Whole company", item: pick("all", null, null) }] }],
    location: () => [
      {
        heading: "",
        choices: places.map((place) => ({
          key: place.id,
          label: place.name,
          more: place.city ?? undefined,
          item: pick("location", place.id, place.name),
        })),
      },
    ],
    area: () =>
      places.map((place) => ({
        heading: place.name,
        choices: place.areas.map((one) => ({
          key: one.id,
          label: one.name,
          item: pick("area", one.id, `${place.name} › ${one.name}`),
        })),
      })),
    same_area: () => {
      const all = places.flatMap((place) => place.areas.map((one) => ({ place, one })));
      const called = (name: string) => name.toLowerCase();
      return [...new Set(all.map(({ one }) => called(one.name)))]
        .map((name) => all.filter(({ one }) => called(one.name) === name))
        .filter((same) => same.length > 1)
        .map((same) => ({
          heading: same[0]!.one.name,
          choices: same.map(({ place }) => ({
            key: `${same[0]!.one.id} ${place.id}`,
            label: place.name,
            item: {
              ...pick("same_area", same[0]!.one.id, same[0]!.one.name),
              location_ids: [place.id],
              places: [place.name],
            },
          })),
        }));
    },
    team: () => [
      {
        heading: "",
        choices: teams.map((one) => ({
          key: one.id,
          label: one.name,
          more: one.locations.join(", "),
          item: pick("team", one.id, one.name),
        })),
      },
    ],
    device: () => [
      {
        heading: "",
        choices: (devices ?? [])
          .filter(({ number, more }) => `${number} ${more}`.toLowerCase().includes(find))
          .map(({ id, number, more }) => ({ key: id, label: number, more, item: pick("device", id, number) })),
      },
    ],
    person: () => {
      return [
        {
          heading: "",
          choices: people
            .filter((person) => `${person.name} ${person.user_number}`.toLowerCase().includes(find))
            .map((person) => ({
              key: person.id,
              label: person.name,
              more: `${person.location} › ${person.area}`,
              item: pick("person", person.id, person.name),
            })),
        },
      ];
    },
  };
  const before: Partial<Record<Kind, ReactNode>> = {
    all: <p className="small">Everyone, now and in future, in every {location.one}.</p>,
    device: search("Search device name"),
    person: search("Search name or User ID"),
  };
  const after: Partial<Record<Kind, string>> = {
    same_area: `Tick the ${location.many} where this ${area.one} should count. One label is made per ${area.one}.`,
  };
  const tabs: [Kind, string][] = [
    ["all", "Whole company"],
    ["location", location.Many],
    ["area", area.Many],
    ["same_area", `Same ${area.one} in several`],
    ["team", team.Many],
    ...(devices ? [["device", "Devices"] as [Kind, string]] : []),
    ["person", "People"],
  ];

  const tick = (choice: Choice, on: boolean) => {
    const next = on ? [...picked, choice] : picked.filter((one) => one.key !== choice.key);
    setPicked(next);
    props.onPick(next.length > 0);
  };
  const add = () => {
    if (!picked.length) return showToast("Tick at least one");
    const items: ScopeItem[] = [];
    for (const { item } of picked) {
      const same =
        item.kind === "same_area" && items.find((one) => one.kind === "same_area" && one.target_id === item.target_id);
      if (same) {
        same.location_ids = [...same.location_ids!, ...item.location_ids!];
        same.places = [...same.places!, ...item.places!];
      } else items.push({ ...item, side: props.side });
    }
    props.onAdd(items);
  };

  const shown = lists[tab]();
  return (
    <div className="sc-add">
      <div className="tabs" role="group" aria-label="What to pick from">
        {tabs
          .filter(([kind]) => props.side === "include" || !["all", "same_area"].includes(kind))
          .map(([kind, words]) => (
            <button
              key={kind}
              type="button"
              className={kind === tab ? "on" : undefined}
              aria-pressed={kind === tab}
              onClick={() => {
                setTab(kind);
                setAsked("");
              }}
            >
              {words}
            </button>
          ))}
      </div>
      <div className="scopebox" style={{ maxHeight: 220, borderTop: 0 }}>
        {before[tab]}
        {shown.map(({ heading, choices }) => (
          <div key={heading} role="group" aria-label={heading || undefined}>
            {heading && (
              <div className="overline" style={{ margin: "6px 0 2px" }}>
                {heading}
              </div>
            )}
            {choices.map((choice) => (
              <label key={choice.key}>
                <input
                  type="checkbox"
                  checked={picked.some((one) => one.key === choice.key)}
                  onChange={(event) => tick(choice, event.target.checked)}
                />{" "}
                {choice.label} {choice.more && <span className="subtle">· {choice.more}</span>}
              </label>
            ))}
          </div>
        ))}
        {shown.every(({ choices }) => !choices.length) && <p className="small muted">Nothing to pick here.</p>}
        {after[tab] && (
          <p className="small muted" style={{ marginTop: 6 }}>
            {after[tab]}
          </p>
        )}
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        <span className="small muted sp" role="status">
          {picked.length} picked
        </span>
        <Button small onClick={props.onCancel}>
          Cancel
        </Button>
        <Button small look="main" onClick={add}>
          {props.side === "include" ? "Add to Include" : "Add to Exclude"}
        </Button>
      </div>
    </div>
  );
}
