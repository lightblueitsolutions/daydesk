"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { duration } from "@/lib/formats";
import { useTerms } from "@/modules/words/context";
import { Icon } from "@/ui/icon";
import { Badge, Tag } from "@/ui/marks";
import { Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { Person } from "@/ui/people";
import { ButtonLink } from "@/ui/button";
import { EmptyState } from "@/ui/states";
import { Table } from "@/ui/table";
import {
  dayLabel,
  known,
  modeWords,
  nowWords,
  peopleOnAPage,
  productiveShare,
  typingSpeed,
  type Figures,
  type People,
} from "./day";

/** One row for each monitored person, for one day. */
export function PeopleList({
  hidden,
  monitored,
  found,
  people,
  day,
  today,
  find,
  page,
  opensUsers,
}: People & { day: string; today: string; find: string; page: number; opensUsers?: boolean }) {
  const path = usePathname();
  const { location, team } = useTerms();
  const [typed, setTyped] = useFilter(find, (words) => address(path, { day, find: words }));
  const figure = (of: Figures | null, words: (figures: Figures) => string | null) => {
    const figures = known(of);
    return (figures && words(figures)) ?? "—";
  };
  return (
    <div className="stack">
      {hidden > 0 && (
        <div className="ban info">
          <Icon name="eye-off" />
          <span>
            {hidden === 1 ? '1 person marked "not monitored" is' : `${hidden} people marked "not monitored" are`} hidden
            from these lists and filters (for example people with no device).
          </span>
        </div>
      )}
      {monitored ? (
        <Panel
          title={`Activity · ${dayLabel(day, today)}`}
          flush
          actions={
            <input
              className="inp"
              style={{ width: 200, height: 26 }}
              placeholder="Filter by name"
              aria-label="Filter people"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
            />
          }
        >
          <Table
            rows={people}
            rowKey={(person) => person.number}
            href={(person) => `/person-${person.number}?day=${day}`}
            empty="Nothing to show."
            columns={[
              { head: "Person", cell: (person) => <Person name={person.name} detail={person.title ?? undefined} /> },
              {
                head: "Mode",
                cell: (person) => (
                  <Tag accent={person.mode === "interactive"} about="Monitoring mode">
                    {modeWords[person.mode] + (person.own_mode ? " · own" : "")}
                  </Tag>
                ),
              },
              { head: location.One, cell: (person) => `${person.location} › ${person.area}` },
              { head: "Devices", number: true, cell: (person) => person.devices },
              {
                head: "Worked",
                number: true,
                cell: ({ day: of }) =>
                  figure(
                    of,
                    ({ worked, state }) => duration(worked) + (state === "partial" && day !== today ? " so far" : ""),
                  ),
              },
              {
                head: "Idle",
                number: true,
                cell: ({ day }) => figure(day, ({ idle }) => (idle === null ? null : duration(idle))),
              },
              {
                head: "Private",
                number: true,
                cell: ({ day }) => figure(day, (figures) => (figures.private ? duration(figures.private) : null)),
              },
              { head: "Productive", number: true, cell: ({ day }) => figure(day, productiveShare) },
              {
                head: "Typing",
                number: true,
                cell: ({ day }) =>
                  figure(day, (figures) => {
                    const speed = typingSpeed(figures);
                    return speed === null ? null : `${speed} WPM`;
                  }),
              },
              {
                head: "Now",
                cell: ({ now }) => <Badge kind={nowWords[now][0]}>{nowWords[now][1]}</Badge>,
              },
            ]}
          />
          <Pager
            page={page}
            size={peopleOnAPage}
            total={found}
            address={(other) => address(path, { day, find, page: other })}
          />
        </Panel>
      ) : (
        <EmptyState text={`No monitored people in your ${team.many} or scope.`}>
          {opensUsers && (
            <ButtonLink small href="/set-users">
              Open User Master
            </ButtonLink>
          )}
        </EmptyState>
      )}
    </div>
  );
}

const address = (path: string, asked: Record<string, string | number>) =>
  `${path}?${new URLSearchParams(Object.entries(asked).flatMap(([name, value]) => (value ? [[name, `${value}`]] : [])))}`;

/** What stands in the filter. The list follows a moment after the last key. */
function useFilter(asked: string, addressOf: (words: string) => string) {
  const router = useRouter();
  const [typed, setTyped] = useState(asked);
  const waiting = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(waiting.current), []);
  const change = (words: string) => {
    setTyped(words);
    clearTimeout(waiting.current);
    waiting.current = setTimeout(() => router.replace(addressOf(words.trim()), { scroll: false }), 300);
  };
  return [typed, change] as const;
}
