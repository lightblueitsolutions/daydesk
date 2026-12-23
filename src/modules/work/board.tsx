"use client";

import Link from "next/link";
import { useOptimistic, useState, type ComponentProps } from "react";
import { Icon } from "@/ui/icon";
import { StatusMark } from "@/ui/marks";
import { Avatar } from "@/ui/people";
import { useSaving } from "@/ui/saving";
import { moveTask } from "./actions";
import { NewTask } from "./task-popup";
import { nearDay, optionsOf, statuses, type Status, type TaskLine, type TasksPage } from "./work";

type Props = {
  list: TasksPage;
  /** What a new card in a column starts with. Given to people who may add tasks here. */
  addTo?: (status: Status) => Omit<ComponentProps<typeof NewTask>, "label" | "small">;
};

/** A column for each status. A card is dragged to another one, or moved with the list on it, on a phone and with the keyboard. */
export function TaskBoard({ list, addTo }: Props) {
  const [, save] = useSaving();
  // Where a card was put, while that is on its way to the database.
  const [moved, show] = useOptimistic<Record<string, Status>, [string, Status]>({}, (all, [id, to]) => ({
    ...all,
    [id]: to,
  }));
  const [dragged, setDragged] = useState<TaskLine>();
  const [over, setOver] = useState<Status>();
  const statusOf = (task: TaskLine) => moved[task.id] ?? task.status;
  const move = (task: TaskLine, to: Status) => {
    if (to === statusOf(task)) return;
    save(
      () => moveTask(task.id, task.code, to),
      `${task.code} → ${statuses[to][0]}`,
      () => show([task.id, to]),
    );
  };
  return (
    <div className="kb">
      {(Object.keys(statuses) as Status[]).map((status) => {
        const [name, mark] = statuses[status];
        const cards = list.tasks.filter((task) => statusOf(task) === status);
        const cameHere = cards.length - list.tasks.filter((task) => task.status === status).length;
        return (
          <section
            key={status}
            className={dragged && over === status ? "kcol over" : "kcol"}
            aria-label={name}
            onDragOver={(event) => {
              if (!dragged) return;
              event.preventDefault();
              setOver(status);
            }}
            onDrop={(event) => {
              if (!dragged) return;
              event.preventDefault();
              move(dragged, status);
              setDragged(undefined);
            }}
          >
            <div className="kh">
              <StatusMark kind={mark} />
              {name}
              <span className="ts">{list.counts[status] + cameHere}</span>
            </div>
            {cards.map((task) => (
              <Card
                key={task.id}
                task={task}
                today={list.today}
                move={task.may_edit ? (to) => move(task, to) : undefined}
                status={status}
                onDrag={setDragged}
              />
            ))}
            {addTo && <NewTask small label="Add card" {...addTo(status)} />}
          </section>
        );
      })}
    </div>
  );
}

type CardProps = {
  task: TaskLine;
  today: string;
  status: Status;
  /** Given for a task that this person may change. */
  move?: (to: Status) => void;
  onDrag: (task: TaskLine | undefined) => void;
};

function Card({ task, today, status, move, onDrag }: CardProps) {
  const parts = task.subtasks + task.checks;
  return (
    <div
      className="kcard"
      draggable={Boolean(move)}
      onDragStart={(event) => {
        // Words marked on a card can be dragged too, by anyone.
        if (!move) return;
        // Firefox drags nothing without something to carry.
        event.dataTransfer.setData("text/plain", task.code);
        event.dataTransfer.effectAllowed = "move";
        onDrag(task);
      }}
      onDragEnd={() => onDrag(undefined)}
    >
      <div className="id">{task.code}</div>
      <div className="nm">
        <Link className="cover" href={`/task-${task.code}`} draggable={false}>
          {task.title}
        </Link>
      </div>
      <div className="mt">
        <Icon name="calendar" size={14} />
        <span className="mono">{nearDay(task.due_on, today)}</span>
        {task.comments > 0 && (
          <>
            <Icon name="message" size={14} />
            <span className="mono">{task.comments}</span>
          </>
        )}
        {parts > 0 && (
          <>
            <Icon name="checkbox" size={14} />
            <span className="mono">{`${task.subtasks_done + task.checks_done}/${parts}`}</span>
          </>
        )}
        <span className="sr">{task.assignee}</span>
        <Avatar name={task.assignee} />
      </div>
      {move && (
        <select
          className="inp"
          aria-label={`Status of ${task.code}`}
          value={status}
          onChange={(event) => move(event.target.value as Status)}
        >
          {optionsOf(statuses).map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
