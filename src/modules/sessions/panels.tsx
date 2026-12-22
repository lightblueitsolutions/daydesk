"use client";

import Form from "next/form";
import { momentOf } from "@/lib/dates";
import { FormProblem, PageForm, SendButton, TextField } from "@/ui/form";
import { Button } from "@/ui/button";
import { Tag } from "@/ui/marks";
import { Panel } from "@/ui/page";
import { Table, type Column } from "@/ui/table";
import { endMyOthers, endTicked } from "./actions";
import type { Session } from "./data";

type Rows = { sessions: Session[]; timeZone: string };

const mono = (text: string) => <span className="mono">{text}</span>;

const columns = (timeZone: string): Column<Session>[] => [
  { head: "Browser", cell: (row) => row.browser },
  { head: "Place", cell: (row) => [row.place, row.ip].filter(Boolean).join(" · ") || "—" },
  { head: "Signed in", cell: (row) => mono(momentOf(row.signed_in_at, timeZone)) },
  { head: "Last active", cell: (row) => mono(momentOf(row.last_active_at, timeZone)) },
];

/** Where the person is signed in, in My profile. */
export function MySessions({ sessions, timeZone }: Rows) {
  return (
    <PageForm action={endMyOthers} first={{}}>
      {(answer) => (
        <Panel
          title="My sessions"
          flush
          actions={sessions.length > 1 && <SendButton small>Sign out other devices</SendButton>}
        >
          <Table
            rows={sessions}
            rowKey={(row) => row.id}
            empty="Nothing here yet."
            columns={[
              {
                head: "Device",
                cell: (row) => (
                  <span className="row">
                    {row.device} {row.is_this_one && <Tag>This device</Tag>}
                  </span>
                ),
              },
              ...columns(timeZone),
            ]}
          />
          <FormProblem>{answer.problem}</FormProblem>
        </Panel>
      )}
    </PageForm>
  );
}

/** Where everyone is signed in, for a Super Admin. */
export function EveryonesSessions({ sessions, timeZone, find }: Rows & { find: string }) {
  return (
    <Panel title="Signed-in devices">
      <Form action="/set-security" className="inline-edit" style={{ marginBottom: 12 }}>
        <TextField
          key={find}
          name="find"
          label="Find a person"
          type="search"
          defaultValue={find}
          beside={<Button type="submit">Find</Button>}
        />
      </Form>
      <PageForm action={endTicked} first={{}}>
        {(answer) => (
          <>
            <Table
              rows={sessions}
              rowKey={(row) => row.id}
              empty={find ? "Nobody with this name is signed in." : "Nothing here yet."}
              columns={[
                {
                  head: "Person",
                  cell: (row) =>
                    row.is_this_one ? (
                      <span className="row">
                        {row.name} <Tag>This device</Tag>
                      </span>
                    ) : (
                      <label className="row">
                        <input
                          type="checkbox"
                          name="session"
                          value={row.id}
                          aria-label={`${row.name}, ${row.device}, ${row.browser}`}
                        />
                        {row.name}
                      </label>
                    ),
                },
                { head: "Device", cell: (row) => row.device },
                ...columns(timeZone),
              ]}
            />
            <FormProblem>{answer.problem}</FormProblem>
            {sessions.some((row) => !row.is_this_one) && <SendButton>Sign out ticked devices</SendButton>}
          </>
        )}
      </PageForm>
    </Panel>
  );
}
