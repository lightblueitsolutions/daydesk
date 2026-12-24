"use client";

import { useState } from "react";
import { useModules } from "@/modules/me/modules";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { FormPopup, SelectField, TextField } from "@/ui/form";
import { PageHead, Panel } from "@/ui/page";
import { shiftWords } from "@/modules/shifts/shifts";
import { Tag } from "@/ui/marks";
import { Person } from "@/ui/people";
import { Table } from "@/ui/table";
import { saveTeam } from "./actions";
import type { Leader, Team } from "./data";

type Props = { teams: Team[]; chain: "whole" | "direct"; leaders?: Leader[] };

/** Every team the person sees. `leaders` is given to those who may change teams. */
export function Teams({ teams, chain, leaders }: Props) {
  const { team: word, location } = useTerms();
  const { monitoring, work } = useModules();
  const [open, setOpen] = useState<Team | "new">();
  return (
    <>
      <PageHead
        title="Teams" // words-ok: menu label
        description={[
          `Who reports to whom. ${word.Many} can span ${location.many}.`,
          ...(monitoring
            ? [
                `Used for app lists,${work ? " off-task limits," : ""} site blocking and shifts; never for mode or capture settings.`,
              ]
            : []),
        ].join(" ")}
        actions={
          leaders && (
            <Button look="main" icon="plus" onClick={() => setOpen("new")}>
              {`New ${word.one}`}
            </Button>
          )
        }
      />
      <Panel
        title={word.Many}
        flush
        actions={
          <span className="ts">Reporting chain: {chain === "whole" ? "whole chain" : "direct reportees only"}</span>
        }
      >
        <Table
          rows={teams}
          rowKey={(team) => team.id}
          empty="Nothing here yet."
          columns={[
            { head: word.One, cell: (team) => <b>{team.name}</b> },
            { head: "Manager", cell: (team) => <Person name={team.manager} /> },
            { head: "Members", cell: (team) => team.members, number: true },
            { head: location.Many, cell: (team) => team.locations.join(", ") || "—" },
            ...(teams.some(({ shifts }) => shifts)
              ? [
                  {
                    head: "Shifts",
                    cell: ({ shifts }: Team) =>
                      shifts?.length
                        ? shifts.map((shift, place) => [
                            place > 0 && " ",
                            <Tag key={shift.id}>{shiftWords(shift)}</Tag>,
                          ])
                        : "—",
                  },
                ]
              : []),
            { head: "About", cell: (team) => <span className="small muted">{team.about ?? "—"}</span>, wrap: true },
            ...(leaders
              ? [
                  {
                    head: "",
                    cell: (team: Team) => (
                      <Button small onClick={() => setOpen(team)}>
                        Edit
                      </Button>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </Panel>
      {open && leaders && (
        <TeamPopup team={open === "new" ? undefined : open} leaders={leaders} onClose={() => setOpen(undefined)} />
      )}
    </>
  );
}

function TeamPopup({ team, leaders, onClose }: { team?: Team; leaders: Leader[]; onClose: () => void }) {
  const { team: word } = useTerms();
  const options = leaders.map((leader) => ({ value: leader.id, label: leader.name }));
  // The manager can have left, or hold another role now. They stay until someone else is picked.
  if (team && !leaders.some((leader) => leader.id === team.manager_id))
    options.unshift({ value: team.manager_id, label: team.manager });
  return (
    <FormPopup
      title={team ? `Edit ${team.name}` : `New ${word.one}`}
      save={(typed) => saveTeam(team?.id ?? null, typed)}
      done={team ? "Saved" : `${word.One} created`}
      onClose={onClose}
    >
      <TextField name="name" label="Name" defaultValue={team?.name} maxLength={120} />
      <SelectField name="manager" label="Manager" options={options} defaultValue={team?.manager_id} />
      <TextField name="about" label="About" defaultValue={team?.about ?? ""} maxLength={200} />
    </FormPopup>
  );
}
