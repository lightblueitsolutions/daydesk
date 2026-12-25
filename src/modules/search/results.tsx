"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { count } from "@/lib/formats";
import { useTerms } from "@/modules/words/context";
import { Icon } from "@/ui/icon";
import { PageHead, Panel } from "@/ui/page";
import { Avatar } from "@/ui/people";
import { countFound, personAddress, type SearchResults } from "./search";

export function SearchHead({ words, results }: { words: string; results?: SearchResults }) {
  return (
    <PageHead
      title={words ? `Search: "${words}"` : "Search"}
      description={
        words ? results && `${count(countFound(results), "result")} you have access to` : "Type in the box at the top."
      }
    />
  );
}

/** What was found, by kind. A kind that isn't this person's to search isn't named. */
export function Results({ results, rights }: { results: SearchResults; rights: string[] }) {
  const { task } = useTerms();
  const { people, devices, tasks } = results;
  const kinds = [people, devices, tasks].filter(Boolean).length;
  return (
    <div className={kinds > 1 ? `grid g${kinds}` : "grid"}>
      {people && (
        <Kind title="People" none="No people." found={people}>
          {(one) => (
            <Line key={one.number} href={personAddress(one, rights)} sign={<Avatar name={one.name} />} name={one.name}>
              {one.title && `${one.title} · `}
              <span className="mono">{one.number}</span>
            </Line>
          )}
        </Kind>
      )}
      {devices && (
        <Kind title="Devices" none="No devices." found={devices}>
          {(one) => (
            <Line
              key={one.number}
              href={`/device-${one.number}`}
              sign={
                <span className="ic">
                  <Icon name="screen" size={14} />
                </span>
              }
              name={<span className="mono">{`${one.number} · ${one.name}`}</span>}
            >
              {[one.place ?? "No place yet", one.description].filter(Boolean).join(" · ")}
            </Line>
          )}
        </Kind>
      )}
      {tasks && (
        <Kind title={task.Many} none={`No ${task.many}.`} found={tasks}>
          {(one) => (
            <Line
              key={one.code}
              href={`/task-${one.code}`}
              sign={
                <span className="ic">
                  <Icon name="checkbox" size={14} />
                </span>
              }
              name={one.title}
            >
              <span className="mono">{one.code}</span>
            </Line>
          )}
        </Kind>
      )}
    </div>
  );
}

function Kind<One>(props: {
  title: string;
  none: string;
  found: { found: number; listed: One[] };
  children: (one: One) => ReactNode;
}) {
  const { found, listed } = props.found;
  return (
    <Panel title={props.title} flush>
      {listed.map(props.children)}
      {!found && <div className="empty">{props.none}</div>}
      {found > listed.length && (
        <p className="note" style={{ padding: "8px 12px" }}>
          {`The first ${listed.length} of ${found}. Type more to find the rest.`}
        </p>
      )}
    </Panel>
  );
}

function Line(props: { href?: string; sign: ReactNode; name: ReactNode; children: ReactNode }) {
  return (
    <div className="li">
      {props.sign}
      <div className="bd">
        <b>
          {props.href ? (
            <Link className="cover" href={props.href}>
              {props.name}
            </Link>
          ) : (
            props.name
          )}
        </b>
        <p>{props.children}</p>
      </div>
    </div>
  );
}
