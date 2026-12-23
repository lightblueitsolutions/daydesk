"use client";

import { useState } from "react";
import { useTerms } from "@/modules/words/context";
import { Button } from "@/ui/button";
import { Popup } from "@/ui/dialog";
import { FormPopup, SelectField, TextField } from "@/ui/form";
import { PageHead, Panel } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { Table } from "@/ui/table";
import { deleteRate, saveExchangeRate, saveRate } from "./billing-actions";
import {
  currencyChoices,
  longDay,
  perUnitWords,
  rateLevels,
  rateWords,
  signOf,
  usualCurrencies,
  type Rate,
  type RateLevel,
  type RatesPage,
} from "./billing";
import { Removable } from "./removable";
import { onAPage } from "./work";

const levelWords = (project: string): Record<RateLevel, string> => ({
  person: "Person",
  role: "Role",
  project,
  client: "Client",
});

/** Without the list it still says what the page is about. */
export function RatesHead({ list }: { list?: RatesPage }) {
  const { project } = useTerms();
  const [open, setOpen] = useState(false);
  return (
    <>
      <PageHead
        title="Rates and Currencies"
        description={`Rates by client, ${project.one}, role or person with start dates. When two apply, the most specific wins: person → role → ${project.one} → client.`}
        actions={
          list?.may_edit && (
            <Button look="main" icon="plus" onClick={() => setOpen(true)}>
              Add a rate
            </Button>
          )
        }
      />
      {open && list && <NewRate list={list} onClose={() => setOpen(false)} />}
    </>
  );
}

export function Rates({ list, page }: { list: RatesPage; page: number }) {
  const { project } = useTerms();
  const levels = levelWords(project.One);
  const [open, setOpen] = useState<Rate>();
  const [updates, setUpdates] = useState(false);
  const [looked, setLooked] = useState<RatesPage["currencies"][number]>();
  const own = { currency: list.currency, history: [] };
  return (
    <div className="split">
      <Panel title="Rates" flush>
        <Table
          rows={list.rates}
          rowKey={(rate) => rate.id}
          empty="Nothing here yet."
          columns={[
            { head: "Level", cell: (rate) => levels[rate.level] },
            { head: "Applies to", cell: (rate) => rate.for },
            { head: "Rate", cell: (rate) => <span className="mono">{rateWords(rate, list.currency)}</span> },
            { head: "From", cell: (rate) => <span className="mono">{longDay(rate.starts_on)}</span> },
            ...(list.may_edit
              ? [
                  {
                    head: "",
                    cell: (rate: Rate) => (
                      <Button small aria-label={`Edit the rate of ${rate.for}`} onClick={() => setOpen(rate)}>
                        Edit
                      </Button>
                    ),
                  },
                ]
              : []),
          ]}
        />
        <Pager
          page={page}
          size={onAPage}
          total={list.found}
          address={(other) => (other === 1 ? "/work-rates" : `/work-rates?page=${other}`)}
        />
      </Panel>
      <Panel
        title="Currencies (manual rates, history kept)"
        flush
        actions={
          list.may_edit && (
            <Button look="quiet" small onClick={() => setUpdates(true)}>
              Update rate
            </Button>
          )
        }
      >
        <Table
          rows={[own, ...list.currencies]}
          rowKey={({ currency }) => currency}
          empty="Nothing here yet."
          columns={[
            { head: "Currency", cell: ({ currency }) => <span className="mono">{currency}</span> },
            {
              head: `${signOf(list.currency)} per unit`,
              number: true,
              cell: ({ history }) => perUnitWords(history[0]?.per_unit ?? 1),
            },
            {
              head: "Set on",
              cell: ({ history }) => <span className="mono">{history[0] ? longDay(history[0].starts_on) : "—"}</span>,
            },
            ...(list.currencies.some(({ history }) => history.length > 1)
              ? [
                  {
                    head: "",
                    cell: (one: RatesPage["currencies"][number]) =>
                      one.history.length > 1 && (
                        <Button small aria-label={`History of ${one.currency}`} onClick={() => setLooked(one)}>
                          History
                        </Button>
                      ),
                  },
                ]
              : []),
          ]}
        />
      </Panel>
      {open && <EditRate rate={open} list={list} onClose={() => setOpen(undefined)} />}
      {updates && <NewExchangeRate list={list} onClose={() => setUpdates(false)} />}
      {looked && (
        <Popup title={`${looked.currency} · all rates`} onClose={() => setLooked(undefined)}>
          <div className="bb">
            <Table
              rows={looked.history}
              rowKey={({ starts_on }) => starts_on}
              empty="Nothing here yet."
              columns={[
                { head: "Set on", cell: ({ starts_on }) => <span className="mono">{longDay(starts_on)}</span> },
                {
                  head: `${signOf(list.currency)} per unit`,
                  number: true,
                  cell: ({ per_unit }) => perUnitWords(per_unit),
                },
              ]}
            />
          </div>
          <div className="bf">
            <Button autoFocus onClick={() => setLooked(undefined)}>
              Close
            </Button>
          </div>
        </Popup>
      )}
    </div>
  );
}

function NewRate({ list, onClose }: { list: RatesPage; onClose: () => void }) {
  const { project } = useTerms();
  const levels = levelWords(project.One);
  const [id] = useState(() => crypto.randomUUID());
  const [level, setLevel] = useState<RateLevel>("person");
  const targets = list.choices![level];
  return (
    <FormPopup
      title="Add a rate"
      save={(typed) => saveRate(id, true, typed)}
      done="Rate saved with its start date"
      onClose={onClose}
    >
      <SelectField
        name="level"
        label="Level"
        value={level}
        onChange={({ target }) => setLevel(target.value as RateLevel)}
        options={rateLevels.map((one) => ({ value: one, label: levels[one] }))}
      />
      <SelectField
        key={level}
        name="target"
        label="Applies to"
        hint={
          level === "role"
            ? "Designations, as in User Master. The rate follows the one a person has now, for earlier hours too."
            : undefined
        }
        options={
          targets.length
            ? targets.map((one) => ({ value: one.id, label: one.name }))
            : [{ value: "", label: "Nothing to pick yet" }]
        }
      />
      <RateBoxes list={list} />
    </FormPopup>
  );
}

function EditRate({ rate, list, onClose }: { rate: Rate; list: RatesPage; onClose: () => void }) {
  return (
    <Removable
      label="Delete"
      question={`Delete the rate of ${rate.for}?`}
      says="Hours that had this rate get the one before it, or the next in the order. It can't be undone."
      remove={() => deleteRate(rate.id)}
      done="Rate deleted"
      onClose={onClose}
    >
      {(remove) => (
        <FormPopup
          title={`Rate of ${rate.for}`}
          save={(typed) => saveRate(rate.id, false, typed)}
          done="Saved"
          aside={remove}
          onClose={onClose}
        >
          <RateBoxes list={list} rate={rate} />
          <p className="note">
            Changing it here changes past hours too. For a new price, add a rate with its own first day.
          </p>
        </FormPopup>
      )}
    </Removable>
  );
}

function RateBoxes({ list, rate }: { list: RatesPage; rate?: Rate }) {
  const known = [list.currency, ...list.currencies.map(({ currency }) => currency), ...usualCurrencies];
  return (
    <>
      <div className="grid g2">
        <TextField
          name="amount"
          label="Rate for an hour"
          inputMode="decimal"
          defaultValue={rate?.amount}
          placeholder="e.g. 1200"
          maxLength={20}
        />
        <SelectField
          name="currency"
          label="Currency"
          defaultValue={rate?.currency ?? list.currency}
          options={currencyChoices(rate ? [...known, rate.currency] : known)}
        />
      </div>
      <TextField name="starts_on" label="From" type="date" defaultValue={rate?.starts_on ?? list.today} />
    </>
  );
}

function NewExchangeRate({ list, onClose }: { list: RatesPage; onClose: () => void }) {
  const known = [...list.currencies.map(({ currency }) => currency), ...usualCurrencies];
  return (
    <FormPopup
      title="Update rate"
      save={saveExchangeRate}
      done="New rate saved; old rate kept in history"
      onClose={onClose}
    >
      <SelectField
        name="currency"
        label="Currency"
        options={currencyChoices(known.filter((one) => one !== list.currency)).filter(
          ({ value }) => value !== list.currency,
        )}
      />
      <div className="grid g2">
        <TextField
          name="per_unit"
          label={`${signOf(list.currency)} per unit`}
          inputMode="decimal"
          placeholder="e.g. 84.95"
          maxLength={20}
        />
        <TextField name="starts_on" label="Set on" type="date" defaultValue={list.today} max={list.today} />
      </div>
    </FormPopup>
  );
}
