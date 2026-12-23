"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { duration, grouped } from "@/lib/formats";
import { PageHead, Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { Person } from "@/ui/people";
import { EmptyState } from "@/ui/states";
import { Table } from "@/ui/table";
import { clickRate, nameAmong, peopleOnAPage, typingSpeed, type Input, type Typed } from "./day";
import { addressOf, type Period } from "./period";

export const TypingHead = ({ actions }: { actions?: ReactNode }) => (
  <PageHead
    title="Typing and mouse"
    description="Typing speed, click rate and mouse activity, shown separately. Counts only: DayDesk never records which keys were pressed. Employees do not see their own speeds."
    actions={actions}
  />
);

const tooLittle = "Not enough typing in this period to show a speed.";

/** In a panel. */
export const NotEnough = () => <div className="empty">{tooLittle}</div>;

/** One row for each monitored person, over a period, and the fastest of them as bars. */
export function TypingList({ found, any, people, fastest, period, page }: Typed & { period: Period; page: number }) {
  const path = usePathname();
  if (!any) return <EmptyState text={tooLittle} />;
  const speeds = fastest.map((person) => ({ ...person, speed: typingSpeed(person)! }));
  const highest = Math.max(...speeds.map(({ speed }) => speed), 1);
  const figure = (words: (input: Input) => string | null, after = "") =>
    function Figure({ input }: { input: Input | null }) {
      const value = input && words(input);
      return value === null ? "—" : value + after;
    };
  return (
    <div className="split">
      <Panel title="Per person" flush>
        <Table
          rows={people}
          rowKey={(person) => person.number}
          empty="Nothing to show."
          columns={[
            { head: "Person", cell: (person) => <Person name={person.name} detail={person.title ?? undefined} /> },
            {
              head: "Typing speed",
              number: true,
              cell: figure((input) => typingSpeed(input)?.toString() ?? null, " WPM"),
            },
            {
              head: "Click rate",
              number: true,
              cell: figure((input) => clickRate(input)?.toString() ?? null, " / min"),
            },
            { head: "Mouse active", number: true, cell: figure(({ mouse }) => duration(mouse)) },
            { head: "Key presses", number: true, cell: figure(({ keys }) => grouped(keys)) },
          ]}
        />
        <Pager
          page={page}
          size={peopleOnAPage}
          total={found}
          address={(other) => `${path}?${addressOf(period)}&page=${other}`}
        />
      </Panel>
      <Panel title="Typing speed (WPM)">
        {speeds.length ? (
          <div className="hbars">
            {speeds.map((person) => (
              <div className="hrow" key={person.number}>
                <span>{nameAmong(person, fastest)}</span>
                <div className="bar">
                  <span style={{ width: `${(person.speed / highest) * 100}%`, background: "var(--chart-1)" }} />
                </div>
                <span className="num">{person.speed}</span>
              </div>
            ))}
          </div>
        ) : (
          <NotEnough />
        )}
      </Panel>
    </div>
  );
}
