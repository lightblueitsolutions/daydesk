"use client";

import Link from "next/link";
import { Fragment } from "react";
import { useTerms } from "@/modules/words/context";
import { barOf, ganttDates, nearDay, type Status, type TaskLine, type TasksPage } from "./work";

const looks: Record<Status, string> = { todo: "", in_progress: " prog", in_review: " prog", done: " done" };
const legend = [
  ["ok", "Done"],
  ["acc", "In progress"],
  ["c2", "Planned"],
];

/** Each task as a bar from its start to its due date. It scrolls in its own box. */
export function Gantt({ list }: { list: TasksPage }) {
  const { task } = useTerms();
  const dates = ganttDates(list.today);
  return (
    <>
      <div className="scroll" role="region" aria-label="Gantt" tabIndex={0}>
        <div className="gantt">
          <div className="gl hd">{task.One}</div>
          <div
            className="gr hd"
            style={{ display: "grid", gridTemplateColumns: `repeat(${dates.length},1fr)`, lineHeight: "34px" }}
          >
            {dates.map((date) => (
              <span key={date} style={{ paddingLeft: 4, whiteSpace: "nowrap" }}>
                {nearDay(date, date)}
              </span>
            ))}
          </div>
          {list.tasks.map((one) => (
            <Fragment key={one.id}>
              <div className="gl">
                <span className="mono subtle">{one.code}</span> <Link href={`/task-${one.code}`}>{one.title}</Link>
              </div>
              <div className="gr">
                <Bar task={one} columns={dates.length} today={list.today} />
              </div>
            </Fragment>
          ))}
        </div>
      </div>
      <div className="legend">
        {legend.map(([look, words]) => (
          <span key={look}>
            <i className={`lg-${look}`} />
            {words}
          </span>
        ))}
      </div>
    </>
  );
}

function Bar({ task, columns, today }: { task: TaskLine; columns: number; today: string }) {
  const bar = barOf(task, today);
  if (!bar)
    return (
      <span className="subtle" style={{ paddingLeft: 4, lineHeight: "34px" }}>
        No dates
      </span>
    );
  const share = 100 / columns;
  const words = `${task.title}, ${nearDay(bar.from, today)} → ${nearDay(bar.to, today)}`;
  return (
    <span
      className={`gb${looks[task.status]}`}
      role="img"
      aria-label={words}
      title={words}
      style={{ left: `${bar.column * share}%`, width: `${bar.columns * share - 0.6}%` }}
    />
  );
}
