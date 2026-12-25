"use server";

import { redirect } from "next/navigation";
import { installerLink, newestProgram, type Program } from "@/lib/program";
import { asPerson, run, sessionEnded } from "@/lib/database/clients";
import type { Me } from "@/modules/me/data";
import { change } from "@/modules/settings/server";
import { failed, wayBack, words } from "@/modules/sign-in/server";
import type { SaveResult } from "@/ui/form";
import { longestDescription, mayDownload, monitoredToSave } from "./device";
import { longestNumber } from "./number";

type Saved = { warning: "not_monitored" | null };
const quiet = { ok: true, done: "Saved. This person is not monitored, so nothing is recorded for them." } as const;

const noPerson = { fields: { person: "Couldn't save. A one-person device needs a person." } };
const noArea = { fields: { area: "Choose one from the list." } };
const refusals = {
  "invalid: person": noPerson,
  "invalid: area": noArea, // words-ok: the database's own name
  "invalid: monitored_accounts": {
    problem: "Someone changed which accounts are monitored meanwhile. Reload the page and look at it again.",
  },
  "invalid: work_accounts": {
    fields: {
      accounts: "Check the names. When two accounts have the same short name, type the full one, such as HOME\\asha.",
    },
  },
};

export async function saveDeviceSetUp(device: { id: string; number: string }, typed: FormData): Promise<SaveResult> {
  const [use, ownership] = [words(typed, "use"), words(typed, "ownership")];
  const person = use === "personal" ? words(typed, "person") : "";
  const area = use === "personal" ? "" : words(typed, "area");
  const monitored = monitoredToSave(words(typed, "monitored"), words(typed, "was"));
  const selected = monitored === "selected";
  const ticked = [...typed.keys()]
    .filter((name) => name.startsWith("account-"))
    .map((name) => name.slice("account-".length));
  const accounts = words(typed, "accounts")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
  if (use === "personal" && !person) return { ok: false, ...noPerson };
  if (use !== "personal" && !area) return { ok: false, ...noArea };
  if (selected && !accounts.length && !ticked.length)
    return { ok: false, fields: { accounts: "Tick or type at least one account." } };
  const values = {
    device_id: device.id,
    device_use: use,
    ownership,
    person_id: person || null,
    area_id: area || null,
    work_accounts: selected ? accounts : null,
    monitored_accounts: monitored,
    known_accounts: selected ? ticked : null,
  };
  const saved = await change<Saved>(`/device-${device.number}`, "device_assign", values, refusals);
  if (!saved.ok) return saved;
  if (saved.answer.warning) return quiet;
  return selected && words(typed, "was") === "all"
    ? { ok: true, done: "Saved · capture on other accounts stopped at once" }
    : { ok: true };
}

export async function matchAccount(
  account: { id: string; name: string; device: string; matched: boolean },
  typed: FormData,
): Promise<SaveResult> {
  const person = words(typed, "person");
  if (!person && !account.matched) return { ok: false, fields: { person: "Choose a person." } };
  const saved = await change<Saved>(
    `/device-${account.device}`,
    "device_account_match",
    { account_id: account.id, person_id: person || null },
    {
      duplicate: { fields: { person: "This person is already tied to another account on this device." } },
      own_monitoring: {
        fields: { person: "This device has a capture setting of its own, so someone else has to match you." },
      },
    },
  );
  if (!saved.ok) return saved;
  if (saved.answer.warning) return quiet;
  return { ok: true, done: person ? `${account.name} matched` : `${account.name} is no longer matched` };
}

/** An Admin's own name and words for a device, and whether it is a desktop or a laptop. */
export async function saveDeviceDetails(device: { id: string; number: string }, typed: FormData): Promise<SaveResult> {
  // Left as it was, it isn't sent: the device may have got another number since the pop-up was opened.
  const number = words(typed, "number").toUpperCase();
  const saved = await change(
    `/device-${device.number}`,
    "device_describe",
    {
      device_id: device.id,
      device_number: number === device.number ? null : number,
      description: words(typed, "description"),
      form: words(typed, "form"),
    },
    {
      "invalid: device_number": {
        fields: {
          number: `Use 1 to ${longestNumber} letters and digits, with at least one letter. Hyphens go between them.`,
        },
      },
      "duplicate: device_number": { fields: { number: "Another device has this name. Change that one first." } },
      "invalid: description": { fields: { description: `Use at most ${longestDescription} characters.` } },
    },
  );
  return saved.ok ? { ok: true } : saved;
}

/** The device is refused at its next contact, and gives back its seat. */
export const cancelKey = async (device: { id: string; number: string }): Promise<SaveResult> => {
  const saved = await change(`/device-${device.number}`, "device_key_cancel", { device_id: device.id });
  return saved.ok ? { ok: true } : saved;
};

/** Its history goes on from the earlier device's, or it is never asked about that one again. */
export async function answerSameDevice(device: { id: string; number: string }, typed: FormData): Promise<SaveResult> {
  const answer = words(typed, "same");
  if (answer !== "yes" && answer !== "no") return { ok: false, fields: { same: "Choose one." } };
  const saved = await change(`/device-${device.number}`, "device_is_same", {
    device_id: device.id,
    is_same: answer === "yes",
  });
  return saved.ok ? { ok: true } : saved;
}

/** The version that "Download installer" would give. */
export async function findProgram(): Promise<Program | { problem: string }> {
  const problem = "The program can't be downloaded now. Try again later.";
  try {
    const me = await run<Me | null>(await asPerson(), "me");
    if (!me) redirect(await wayBack("/mon-all-devices"));
    const program = mayDownload(me.rights) && (await newestProgram());
    return program || { problem };
  } catch (error) {
    if (sessionEnded(error)) redirect(await wayBack("/mon-all-devices"));
    failed(error, problem);
    return { problem };
  }
}

/** A link to the newest installer for this company. It holds a new code, and the one before it stops. */
export async function startInstaller(): Promise<{ link: string } | { problem: string }> {
  const program = await findProgram();
  if ("problem" in program) return program;
  const code = await change<string>("/mon-all-devices", "enrolment_code_renew", {});
  if (!code.ok) return { problem: "Couldn't download the installer. Try again." };
  return { link: installerLink(program.version, code.answer) };
}
