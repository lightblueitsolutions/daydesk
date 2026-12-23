"use client";

import { useState } from "react";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { FormPopup, SelectField, TextField } from "@/ui/form";
import { Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { useSaving } from "@/ui/saving";
import { EmptyState } from "@/ui/states";
import { Table, type Column } from "@/ui/table";
import { archiveClient, deleteClient, saveClient } from "./billing-actions";
import {
  clientsAddress,
  currencyChoices,
  paymentTerms,
  usualCurrencies,
  type Client,
  type ClientsPage,
} from "./billing";
import { Removable } from "./removable";
import { WorkHead } from "./timer-parts";
import { onAPage } from "./work";

type Start = Pick<ClientsPage, "currency" | "country">;

/** `start` is for someone who may add a client. */
export function ClientsHead({ start }: { start?: Start }) {
  return (
    <WorkHead
      title="Clients"
      description="Version 1 billing stops at clients, rates and budgets. Invoices, quotes, expenses and collections come in version 2."
      actions={start && <NewClient start={start} />}
    />
  );
}

function NewClient({ start, small }: { start: Start; small?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        look={small ? undefined : "main"}
        small={small}
        icon={small ? undefined : "plus"}
        onClick={() => setOpen(true)}
      >
        Add a client
      </Button>
      {open && <ClientPopup start={start} onClose={() => setOpen(false)} />}
    </>
  );
}

export function Clients({ list, page, archived }: { list: ClientsPage; page: number; archived: number }) {
  const { project } = useTerms();
  const [open, setOpen] = useState<{ what: "edit" | "archive"; client: Client }>();
  const close = () => setOpen(undefined);
  if (!list.found && !list.archived_found)
    return <EmptyState text="No clients yet.">{list.may_edit && <NewClient small start={list} />}</EmptyState>;
  const about: Column<Client>[] = [
    { head: "ID", cell: (one) => <span className="mono">{one.code}</span> },
    { head: "Name", cell: (one) => one.name },
    { head: "Country", cell: (one) => one.country ?? "—" },
    { head: "Currency", cell: (one) => <span className="mono">{one.currency}</span> },
    { head: "Terms", cell: (one) => one.terms ?? "—" },
    { head: "Tax ID", cell: (one) => <span className="mono">{one.tax_id ?? "—"}</span> },
    {
      head: "Contact",
      cell: (one) => (
        <>
          {one.contact_name ?? "—"}
          {one.phone && <div className="mini mono">{one.phone}</div>}
        </>
      ),
    },
    { head: project.Many, number: true, cell: (one) => one.projects },
  ];
  return (
    <div className="stack">
      <Panel title="Clients" flush>
        <Table
          rows={list.clients}
          rowKey={(one) => one.id}
          empty="Nothing here."
          columns={[
            ...about,
            {
              head: "",
              cell: (client) =>
                list.may_edit ? (
                  <span className="row nw">
                    <Button small aria-label={`Edit ${client.name}`} onClick={() => setOpen({ what: "edit", client })}>
                      Edit
                    </Button>
                    <Button
                      small
                      aria-label={`Archive ${client.name}`}
                      onClick={() => setOpen({ what: "archive", client })}
                    >
                      Archive
                    </Button>
                  </span>
                ) : (
                  "—"
                ),
            },
          ]}
        />
        <Pager
          page={page}
          size={onAPage}
          total={list.found}
          address={(other) => clientsAddress({ page: other, archived })}
        />
      </Panel>
      {list.archived_found > 0 && (
        <Panel title="Archived clients" flush>
          <Table
            rows={list.archived}
            rowKey={(one) => one.id}
            empty="Nothing here."
            columns={[
              ...about,
              ...(list.may_edit ? [{ head: "", cell: (client: Client) => <Restore client={client} /> }] : []),
            ]}
          />
          <Pager
            page={archived}
            size={onAPage}
            total={list.archived_found}
            address={(other) => clientsAddress({ page, archived: other })}
          />
        </Panel>
      )}
      {open?.what === "edit" && <ClientPopup client={open.client} start={list} onClose={close} />}
      {open?.what === "archive" && <ArchivePopup client={open.client} onClose={close} />}
    </div>
  );
}

function Restore({ client }: { client: Client }) {
  const [saving, save] = useSaving();
  return (
    <Button
      small
      aria-label={`Restore ${client.name}`}
      disabled={saving}
      onClick={() => save(() => archiveClient(client.id, false), "Client restored")}
    >
      Restore
    </Button>
  );
}

function ArchivePopup({ client, onClose }: { client: Client; onClose: () => void }) {
  const { project } = useTerms();
  const popup = { save: () => archiveClient(client.id, true), saveLabel: "Archive", done: "Client archived", onClose };
  if (client.projects)
    return (
      <FormPopup title="Can't delete this client" {...popup}>
        <p>{`This client has ${project.many}. Archive it instead: it leaves pick-lists and keeps all history.`}</p>
      </FormPopup>
    );
  return (
    <Removable
      label="Delete"
      question={`Delete ${client.name}?`}
      says="It goes with its rates. It can't be undone."
      remove={() => deleteClient(client.id)}
      done="Client deleted"
      onClose={onClose}
    >
      {(remove) => (
        <FormPopup title="Archive client?" aside={remove} {...popup}>
          <p>Archive this client? It leaves pick-lists, and you can bring it back at any time.</p>
        </FormPopup>
      )}
    </Removable>
  );
}

function ClientPopup({ client, start, onClose }: { client?: Client; start: Start; onClose: () => void }) {
  const [id] = useState(() => client?.id ?? crypto.randomUUID());
  const terms = client?.terms && !paymentTerms.includes(client.terms) ? [client.terms, ...paymentTerms] : paymentTerms;
  return (
    <FormPopup
      title={client ? `Edit ${client.name}` : "Add a client"}
      save={(typed) => saveClient(id, client, typed)}
      done={client ? "Saved" : "Client added"}
      onClose={onClose}
    >
      <TextField name="name" label="Name" defaultValue={client?.name} maxLength={120} />
      <div className="grid g2">
        <TextField
          name="country"
          label="Country"
          defaultValue={
            client ? (client.country ?? "") : new Intl.DisplayNames("en", { type: "region" }).of(start.country)
          }
          maxLength={80}
        />
        <SelectField
          name="currency"
          label="Currency"
          defaultValue={client?.currency ?? start.currency}
          options={currencyChoices([start.currency, ...usualCurrencies, ...(client ? [client.currency] : [])])}
        />
      </div>
      <div className="grid g2">
        <TextField name="tax_id" label="Tax ID" defaultValue={client?.tax_id ?? ""} maxLength={60} />
        <SelectField
          name="terms"
          label="Payment terms"
          defaultValue={client ? (client.terms ?? "") : "Advance"}
          options={[
            ...(client && !client.terms ? [{ value: "", label: "—" }] : []),
            ...terms.map((one) => ({ value: one, label: one })),
          ]}
        />
      </div>
      <div className="grid g2">
        <TextField name="contact_name" label="Contact name" defaultValue={client?.contact_name ?? ""} maxLength={120} />
        <TextField
          name="phone"
          label="Contact phone"
          type="tel"
          defaultValue={client?.phone ?? ""}
          placeholder="+91 "
          maxLength={30}
        />
      </div>
    </FormPopup>
  );
}
