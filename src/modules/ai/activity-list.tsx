"use client";

import { useState, useTransition, type FormEvent } from "react";
import { isDate } from "@/modules/activity/day";
import { momentOf } from "@/lib/dates";
import { DownloadButton } from "@/modules/reports/download";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { Chips } from "@/ui/chips";
import { SelectField, TextField } from "@/ui/form";
import { Badge } from "@/ui/marks";
import { Panel } from "@/ui/page";
import { Table, type Column } from "@/ui/table";
import { showToast } from "@/ui/toast";
import { moreActivity } from "./actions";
import { kinds, results, whatOf, type Entry, type Filter } from "./activity";
import type { ActivityPage } from "./data";

type Props = {
  newest: ActivityPage;
  timeZone: string;
  today: string;
  /** Those that are connected now, to choose one. */
  assistants: { id: string; name: string }[];
  /** The one whose entries were asked for, which the newest ones are of. */
  chosen?: string;
  /** For the Super Admin: with the names, and as a file. */
  everyone?: boolean;
};

/** Everything that assistants did or were refused, the newest first. */
export function ActivityList({ newest, timeZone, today, assistants, chosen, everyone = false }: Props) {
  const words = useTerms();
  const [filter, setFilter] = useState<Filter>({ show: "all", connection: chosen });
  const [page, setPage] = useState(1);
  const [list, setList] = useState(newest);
  // What was just disconnected or changed on this page is in the newest list, which then takes over.
  const [last, setLast] = useState(newest);
  if (last !== newest) {
    setLast(newest);
    if (page === 1 && filter.show === "all" && filter.connection === chosen && !filter.from && !filter.to)
      setList(newest);
  }
  const [mistake, setMistake] = useState<string>();
  const [loading, load] = useTransition();

  const get = (wanted: Filter, to = 1) =>
    load(async () => {
      const answer = await moreActivity(everyone, wanted, to).catch(() => ({
        problem: "Couldn't load this. Try again.",
      }));
      if ("problem" in answer) return showToast(answer.problem);
      setFilter(wanted);
      setPage(to);
      setList(answer);
    });
  const apply = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const typed = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const [from, to] = [typed.from, typed.to].map((day) => (isDate(day) ? day : undefined));
    if (from && to && from > to) return setMistake("Choose the first day or a later one.");
    setMistake(undefined);
    get({ show: filter.show, connection: typed.connection || undefined, from, to });
  };

  const columns: Column<Entry>[] = [
    { head: "When", cell: (entry) => <span className="mono">{momentOf(entry.at, timeZone)}</span> },
    ...(everyone ? [{ head: "Person", cell: (entry: Entry) => entry.person }] : []),
    { head: "AI app", cell: (entry) => entry.app, wrap: true },
    { head: "What", cell: (entry) => whatOf(entry, words) },
    { head: "About", cell: (entry) => entry.about ?? "—", wrap: true },
    {
      head: "Result",
      cell: (entry) => (
        <Badge kind={entry.result === "done" ? "success" : entry.result === "refused" ? "warning" : "danger"}>
          {results[entry.result]}
        </Badge>
      ),
    },
  ];
  return (
    <Panel
      title="AI activity"
      flush
      actions={
        everyone && (
          <DownloadButton
            name="ai-activity"
            title="AI activity"
            asked={{ show: filter.show, connection: filter.connection, from: filter.from, to: filter.to }}
          />
        )
      }
    >
      <form onSubmit={apply} noValidate style={{ padding: "12px 12px 0" }}>
        <div className="grid g3">
          <SelectField
            name="connection"
            label="AI app"
            defaultValue={chosen}
            options={[
              { value: "", label: "All, also those that ended" },
              ...assistants.map(({ id, name }) => ({ value: id, label: name })),
            ]}
          />
          <TextField name="from" type="date" label="From" max={today} />
          <TextField name="to" type="date" label="To" max={today} mistake={mistake} />
        </div>
        <div className="row" style={{ marginBottom: 12 }}>
          <Chips
            label="Which entries"
            options={kinds}
            chosen={filter.show}
            choose={(show) => get({ ...filter, show })}
          />
          <span className="sp" />
          <Button small type="submit" disabled={loading}>
            Apply filters
          </Button>
        </div>
      </form>
      <Table rows={list.rows} rowKey={(entry) => entry.id} empty="Nothing here yet." columns={columns} />
      {(page > 1 || list.more) && (
        <nav className="row" style={{ padding: "8px 12px" }} aria-label="Pages">
          <span className="small muted">Page {page}</span>
          <span className="sp" />
          <Button small icon="chevron-left" disabled={page === 1 || loading} onClick={() => get(filter, page - 1)}>
            Previous
          </Button>
          <Button small icon="chevron-right" disabled={!list.more || loading} onClick={() => get(filter, page + 1)}>
            Next
          </Button>
        </nav>
      )}
    </Panel>
  );
}
