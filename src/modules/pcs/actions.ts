"use server";

import { change } from "@/modules/settings/server";
import { words } from "@/modules/sign-in/server";
import type { SaveResult } from "@/ui/form";

type Saved = { warning: "not_monitored" | null };
const quiet = { ok: true, done: "Saved. This person is not monitored, so nothing is recorded for them." } as const;

const noPerson = { fields: { person: "Couldn't save. A Personal PC needs a person." } };
const noArea = { fields: { area: "Choose one from the list." } };
const refusals = {
  "invalid: person": noPerson,
  "invalid: area": noArea, // words-ok: the database's own name
  "invalid: work_accounts": {
    fields: {
      accounts: "Check the names. When two accounts have the same short name, type the full one, such as HOME\\asha.",
    },
  },
};

export async function savePcSetUp(pc: { id: string; number: string }, typed: FormData): Promise<SaveResult> {
  const [use, ownership] = [words(typed, "use"), words(typed, "ownership")];
  const person = use === "personal" ? words(typed, "person") : "";
  const area = use === "personal" ? "" : words(typed, "area");
  const accounts = words(typed, "accounts")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
  if (use === "personal" && !person) return { ok: false, ...noPerson };
  if (use !== "personal" && !area) return { ok: false, ...noArea };
  if (ownership === "employee" && !accounts.length)
    return { ok: false, fields: { accounts: "Choose at least one work account." } };
  const values = {
    pc_id: pc.id,
    pc_use: use,
    ownership,
    person_id: person || null,
    area_id: area || null,
    work_accounts: ownership === "employee" ? accounts : null,
  };
  const saved = await change<Saved>(`/pc-${pc.number}`, "pc_assign", values, refusals);
  if (!saved.ok) return saved;
  if (saved.answer.warning) return quiet;
  return ownership === "employee" && words(typed, "was") !== "employee"
    ? { ok: true, done: "Saved · capture on other accounts stopped at once" }
    : { ok: true };
}

export async function matchAccount(
  account: { id: string; name: string; pc: string; matched: boolean },
  typed: FormData,
): Promise<SaveResult> {
  const person = words(typed, "person");
  if (!person && !account.matched) return { ok: false, fields: { person: "Choose a person." } };
  const saved = await change<Saved>(
    `/pc-${account.pc}`,
    "pc_account_match",
    { account_id: account.id, person_id: person || null },
    {
      duplicate: { fields: { person: "This person is already tied to another account on this PC." } },
      own_monitoring: {
        fields: { person: "This PC has a capture setting of its own, so someone else has to match you." },
      },
    },
  );
  if (!saved.ok) return saved;
  if (saved.answer.warning) return quiet;
  return { ok: true, done: person ? `${account.name} matched` : `${account.name} is no longer matched` };
}
