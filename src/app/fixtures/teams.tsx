"use client";

import { useState } from "react";
import { Button } from "@/ui/button";
import { FormPopup, SelectField, TextField, type SaveResult } from "@/ui/form";
import { Tag } from "@/ui/marks";
import { PageHead, Panel } from "@/ui/page";
import { Person } from "@/ui/people";
import { Table } from "@/ui/table";

const general = ["General 09:30–18:30"];
const teams = [
  [
    "Leadership",
    "Arjun Menon",
    7,
    "Head Office, Port Office, Mumbai Branch",
    general,
    "Managers who report to the Managing Director",
  ],
  ["Sales", "Rahul Varma", 6, "Head Office", general, "Kochi sales desk and front desk"],
  ["Purchase", "Sneha Kurian", 4, "Head Office, Warehouse", general, "Supplier sourcing and purchase orders"],
  ["Accounts", "Thomas Mathew", 4, "Head Office, Mumbai Branch", general, "Books, GST, export incentives"],
  [
    "Logistics",
    "Faizal Rahman",
    7,
    "Port Office, Warehouse",
    ["Early 08:00–17:00", "Late 14:00–23:00"],
    "Documentation, dispatch and warehouse",
  ],
  ["Mumbai", "Priya Deshpande", 5, "Mumbai Branch", ["Mumbai 10:00–19:00"], "Mumbai branch staff"],
  ["Creative", "Rahul Varma", 3, "Head Office", general, "Catalogues, social posts and videos (YouTube allowed)"],
] as const;
const managers = [
  "Arjun Menon",
  "Divya Nair",
  "Rahul Varma",
  "Sneha Kurian",
  "Thomas Mathew",
  "Faizal Rahman",
  "Priya Deshpande",
];

export function Teams({ create }: { create: (typed: FormData) => Promise<SaveResult> }) {
  const [adding, setAdding] = useState(false);
  return (
    <>
      <PageHead
        title="Teams"
        description="Who reports to whom. Teams can span locations. Used for app lists, off-task limits, site blocking and shifts; never for mode or capture settings."
        actions={
          <Button look="main" icon="plus" onClick={() => setAdding(true)}>
            New team
          </Button>
        }
      />
      <Panel title="Teams" flush actions={<span className="ts">Reporting chain: whole chain</span>}>
        <Table
          rows={[...teams]}
          rowKey={([name]) => name}
          href={() => "/fixtures/not-found"}
          empty="Nothing to show."
          columns={[
            { head: "Team", cell: ([name]) => <b>{name}</b> },
            { head: "Manager", cell: ([, manager]) => <Person name={manager} /> },
            { head: "Members", cell: ([, , members]) => members, number: true },
            { head: "Locations", cell: ([, , , places]) => places },
            {
              head: "Shifts",
              cell: ([, , , , shifts]) =>
                shifts.map((shift, place) => [place > 0 && " ", <Tag key={shift}>{shift}</Tag>]),
            },
            { head: "About", cell: ([, , , , , about]) => <span className="small muted">{about}</span> },
          ]}
        />
      </Panel>
      {adding && (
        <FormPopup title="New team" save={create} done="Team created" onClose={() => setAdding(false)}>
          <TextField name="name" label="Name" />
          <SelectField
            name="manager"
            label="Manager"
            options={managers.map((manager) => ({ value: manager, label: manager }))}
          />
        </FormPopup>
      )}
    </>
  );
}
