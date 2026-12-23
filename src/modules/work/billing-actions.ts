"use server";

import { getWords } from "@/modules/company/mine";
import { change } from "@/modules/settings/server";
import { words } from "@/modules/sign-in/server";
import type { SaveResult } from "@/ui/form";
import type { Client } from "./billing";
import { onlyChanged } from "./work";

type Refusals = NonNullable<Parameters<typeof change>[3]>;

async function set(address: string, name: string, values: Record<string, unknown>, refusals?: Refusals) {
  const saved = await change(address, name, values, refusals);
  return (saved.ok ? { ok: true } : saved) satisfies SaveResult;
}

const clients = "/work-clients";
const rates = "/work-rates";
const notYours = { problem: "Your role can't change this." };

/** Adds a client under the ID that its pop-up made, or changes the boxes that differ from what was shown. */
export async function saveClient(id: string, shown: Client | undefined, typed: FormData): Promise<SaveResult> {
  const boxes = Object.fromEntries(
    ["name", "country", "currency", "tax_id", "terms", "contact_name", "phone"].map((box) => [box, words(typed, box)]),
  );
  // An empty box and nothing are the same.
  const before = shown && Object.fromEntries(Object.entries(shown).map(([box, value]) => [box, value ?? ""]));
  return set(
    clients,
    "client_save",
    { client_id: id, is_new: !shown, typed: before ? onlyChanged(boxes, before) : boxes },
    {
      "invalid: name": { fields: { name: "Enter the client name, 2 to 120 letters." } },
      "invalid: country": { fields: { country: "Use up to 80 letters." } },
      "invalid: tax_id": { fields: { tax_id: "Use up to 60 letters." } },
      "invalid: contact_name": { fields: { contact_name: "Use up to 120 letters." } },
      "invalid: phone": { fields: { phone: "Use up to 30 letters." } },
      not_yours: notYours,
    },
  );
}
export const archiveClient = async (id: string, archived: boolean) =>
  set(clients, "client_archive", { client_id: id, archived }, { not_yours: notYours });
export async function deleteClient(id: string): Promise<SaveResult> {
  const { project } = await getWords();
  return set(
    clients,
    "client_delete",
    { client_id: id },
    { has_projects: { problem: `This client has ${project.many}. Archive it instead.` }, not_yours: notYours },
  );
}

const badDay = "Pick a day.";
/** Adds a rate, or puts right what was typed for one. */
export const saveRate = async (id: string, isNew: boolean, typed: FormData) =>
  set(
    rates,
    "rate_save",
    {
      rate_id: id,
      is_new: isNew,
      typed: Object.fromEntries(
        ["level", "target", "amount", "currency", "starts_on"].map((box) => [box, words(typed, box)]),
      ),
    },
    {
      "invalid: target": { fields: { target: "Pick one from the list." } },
      "invalid: amount": { fields: { amount: "Enter an amount such as 1200 or 1200.50." } },
      "invalid: starts_on": { fields: { starts_on: badDay } },
      "duplicate: starts_on": { fields: { starts_on: "There is a rate from this day already. Edit that one." } },
      not_yours: notYours,
    },
  );
export const deleteRate = async (id: string) => set(rates, "rate_delete", { rate_id: id }, { not_yours: notYours });

/** A new exchange rate. The ones before it stay. */
export const saveExchangeRate = async (typed: FormData) =>
  set(
    rates,
    "exchange_rate_save",
    {
      currency: words(typed, "currency"),
      per_unit: words(typed, "per_unit"),
      starts_on: words(typed, "starts_on") || null,
    },
    {
      "invalid: per_unit": { fields: { per_unit: "Enter a number such as 84.95, with up to 6 decimals." } },
      "invalid: starts_on": { fields: { starts_on: "Pick today or an earlier day." } },
      not_yours: notYours,
    },
  );

export async function saveBudget(project: { id: string; code: string }, typed: FormData): Promise<SaveResult> {
  const terms = await getWords();
  return set(
    `/project-${project.code}`,
    "budget_save",
    { project_id: project.id, hours: words(typed, "hours"), amount: words(typed, "amount") },
    {
      "invalid: hours": { fields: { hours: "Enter hours such as 120 or 7.5." } },
      "invalid: amount": { fields: { amount: "Enter an amount such as 240000." } },
      not_open: { problem: `This ${terms.project.one} is archived.` },
      not_yours: notYours,
    },
  );
}
