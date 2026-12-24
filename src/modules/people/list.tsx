"use client";

import { useState, useTransition } from "react";
import { count } from "@/lib/formats";
import { useModules } from "@/modules/me/modules";
import { useTerms } from "@/modules/words/context";
import { Button, ButtonLink } from "@/ui/button";
import { Chips } from "@/ui/chips";
import { Badge, Tag } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { Person } from "@/ui/people";
import { EmptyState } from "@/ui/states";
import { Table } from "@/ui/table";
import { showToast } from "@/ui/toast";
import { openUser } from "./actions";
import type { ListedPerson, PersonDetails } from "./data";
import { AddUser, EditUser } from "./form";
import type { FormChoices, Reader } from "./form";
import { modeWords } from "@/modules/activity/day";

/** Drawing hundreds of rows takes long, and nobody reads them all. */
const onAPage = 100;

type Props = {
  users: ListedPerson[];
  /** The Work seats, for those who may see the plan. */
  seats: { used: number; paid: number } | null;
  choices: FormChoices;
  reader: Reader;
};

/** Everyone in the company whom the reader sees, and the form for each of them. */
export function Users({ users, seats, choices, reader }: Props) {
  const { team } = useTerms();
  const has = useModules();
  const [shown, show] = useState<"active" | "deactivated">("active");
  const [asked, setAsked] = useState("");
  const [page, turn] = useState(1);
  const [open, setOpen] = useState<PersonDetails | "new">();
  const [opening, startOpening] = useTransition();
  const active = users.filter((user) => user.status !== "deactivated");
  const find = asked.trim().toLowerCase();
  const rows = users.filter(
    (user) =>
      (user.status === "deactivated") === (shown === "deactivated") &&
      `${user.name} ${user.username ?? ""} ${user.user_number}`.toLowerCase().includes(find),
  );
  const mayChange = (user: ListedPerson) =>
    reader.mayChange && user.status !== "deactivated" && (reader.isSuperAdmin || !user.is_super_admin);
  const openPerson = (id: string) =>
    startOpening(async () => {
      const answer = await openUser(id);
      if ("problem" in answer) showToast(answer.problem);
      else setOpen(answer);
    });
  const add = reader.mayChange && (
    <Button look="main" icon="plus" onClick={() => setOpen("new")}>
      Add a user
    </Button>
  );
  const bringIn = reader.mayChange && (
    <ButtonLink icon="upload" href="/set-import">
      Import
    </ButtonLink>
  );
  return (
    <>
      <PageHead
        title="User Master"
        description={`${count(active.length, "active person", "active people")}${seats && has.work ? ` · ${seats.used} of ${seats.paid} Work seats used` : ""}. Every person has a product-wide 8-digit User ID that never changes and a username they can change.`}
        actions={
          <>
            {bringIn}
            {add}
          </>
        }
      />
      {users.length === 0 ? (
        <EmptyState text="No users yet.">{add}</EmptyState>
      ) : (
        <div className="stack">
          <div className="row">
            <Chips
              label="Which people"
              options={[
                ["active", "Active"],
                ["deactivated", "Deactivated"],
              ]}
              chosen={shown}
              choose={(which) => {
                show(which);
                turn(1);
              }}
            />
            <span className="sp" />
            <input
              className="inp"
              style={{ maxWidth: 240 }}
              placeholder="Search name, username or User ID"
              aria-label="Search users"
              value={asked}
              onChange={(event) => {
                setAsked(event.target.value);
                turn(1);
              }}
            />
          </div>
          <Panel title="People" flush>
            <Table
              rows={rows.slice((page - 1) * onAPage, page * onAPage)}
              rowKey={(user) => user.id}
              empty="No users match."
              columns={[
                { head: "Person", cell: (user) => <Person name={user.name} detail={user.title ?? undefined} /> },
                { head: "User ID", cell: (user) => <span className="mono">{user.user_number}</span> },
                { head: "Username", cell: (user) => <span className="mono">{user.username ?? "—"}</span> },
                { head: "Employee ID", cell: (user) => <span className="mono">{user.employee_id ?? "—"}</span> },
                { head: "Role", cell: (user) => user.role },
                { head: "Home", cell: (user) => `${user.location} › ${user.area}` },
                { head: team.Many, cell: (user) => user.teams.join(", ") || "—" },
                ...(has.monitoring ? [{ head: "Mode", cell: (user: ListedPerson) => <ModeTag user={user} /> }] : []),
                ...(has.work
                  ? [
                      {
                        head: "Work login",
                        cell: (user: ListedPerson) => <Badge {...yesNo(user.has_work_login, "Yes", "No")} />,
                      },
                    ]
                  : []),
                ...(has.monitoring && has.work
                  ? [
                      {
                        head: "Check",
                        cell: (user: ListedPerson) =>
                          user.is_monitored ? <Badge {...yesNo(user.task_check_on, "On", "Off")} /> : "—",
                      },
                    ]
                  : []),
                {
                  head: "",
                  cell: (user) => (
                    <Button small disabled={opening} onClick={() => openPerson(user.id)}>
                      {mayChange(user) ? "Edit" : "View"}
                    </Button>
                  ),
                },
              ]}
            />
            <Pager page={page} size={onAPage} total={rows.length} turn={turn} />
          </Panel>
        </div>
      )}
      {open === "new" && (
        <AddUser users={active} choices={choices} reader={reader} onClose={() => setOpen(undefined)} />
      )}
      {open && open !== "new" && (
        <EditUser
          key={open.id}
          person={open}
          users={users}
          choices={choices}
          reader={reader}
          onChanged={setOpen}
          onClose={() => setOpen(undefined)}
        />
      )}
    </>
  );
}

const yesNo = (is: boolean, yes: string, no: string) =>
  ({ kind: is ? "success" : "offline", children: is ? yes : no }) as const;

function ModeTag({ user }: { user: ListedPerson }) {
  if (!user.is_monitored) return <Tag>Not monitored</Tag>;
  return (
    <Tag
      accent={user.mode === "interactive"}
      about="Monitoring mode"
    >{`${modeWords[user.mode]}${user.own_mode ? " · own" : ""}`}</Tag>
  );
}
