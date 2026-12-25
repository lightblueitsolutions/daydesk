"use server";

import { asPerson, run } from "@/lib/database/clients";
import { change } from "@/modules/settings/server";
import { itemsToSend, type ScopeItem, type ScopePreview } from "@/modules/scope/scope";
import { later } from "@/modules/sign-in/server";
import { wakeDevices } from "@/lib/wake";
import type { SaveResult } from "@/ui/form";
import {
  appsAndSites,
  listName,
  profilesPage,
  recalculated,
  sinces,
  verdictWords,
  type Decided,
  type Entry,
  type EntryChange,
  type Problem,
  type ProfilePage,
  type SheetRow,
  type Since,
  type Uploaded,
  type Verdict,
} from "./list";

const waiting = {
  still_counting: {
    problem:
      "An earlier change is still being worked into the reports. That takes a few minutes. Save again after that.",
  },
  too_many_tries: { problem: "Too many changes at once. Try again in a few minutes." },
};
const refusals = {
  ...waiting,
  limit_reached: {
    problem:
      "That is more than fits: 200 profiles, 10,000 apps and websites on each, and 500 picks under who it applies to.",
  },
  "invalid: name": { problem: "Give the profile a name of 2 to 60 letters." },
  "duplicate: name": { problem: "There is a profile with this name already." },
  "invalid: scope": { problem: "Something that was picked is gone. Look at who it applies to." },
  "invalid: changes": { problem: "5,000 changes is the most at a time." },
};

/** `counts_from` only comes from our own buttons, but anyone can send anything. */
const sinceOf = (asked: unknown): Since => sinces.find((since) => since === asked) ?? "today";
type Saved = { id: string | null; saved: number; recounted: boolean };

/** Saves a profile, or the company's list. Only what changed is sent. */
export async function saveProfile(
  which: string,
  typed: { name?: string; scope?: ScopeItem[]; changes: EntryChange[] },
  since: Since,
): Promise<SaveResult> {
  const saved = await change<Saved>(
    profilesPage,
    "profile_put",
    {
      which,
      typed: {
        ...(typed.name !== undefined && { name: typed.name }),
        ...(typed.scope && { scope: itemsToSend(typed.scope) }),
        changes: typed.changes,
      },
      since: sinceOf(since),
    },
    {
      ...refusals,
      ...(typed.changes.length > 0 && {
        "invalid: name": {
          problem:
            "The profile needs a name of 2 to 60 letters, and each app or website at most 120. A name to look for needs 3 letters.",
        },
      }),
    },
  );
  if (!saved.ok) return saved;
  return {
    ok: true,
    done: `Saved · ${since === "today" ? "counts from today on" : recalculated(saved.answer.recounted)}`,
  };
}

export async function removeProfile(profile: string, since: Since): Promise<SaveResult> {
  const gone = await change<{ recounted: boolean }>(
    profilesPage,
    "profile_end",
    { profile, since: sinceOf(since) },
    {
      ...waiting,
      in_use: { problem: "A rule uses this profile. Change or delete that rule first, or it would watch for nothing." },
    },
  );
  if (!gone.ok) return gone;
  return { ok: true, done: `Profile removed${since === "today" ? "" : ` · ${recalculated(gone.answer.recounted)}`}` };
}

/** Marks one app or website that was used and is on no list. */
export async function markName(
  which: string,
  entry: Pick<Entry, "kind" | "name" | "verdict">,
  since: Since,
): Promise<SaveResult> {
  const saved = await saveProfile(which, { changes: [entry] }, since);
  return saved.ok ? { ...saved, done: `${entry.name} → ${verdictWords[entry.verdict]}` } : saved;
}

/** Takes in a whole sheet: any number of profiles at once. Rows that can't be read are named, and the rest is saved. */
export async function uploadSheet(
  rows: SheetRow[],
  since: Since,
): Promise<{ ok: true; saved: string[]; problems: Problem[] } | Extract<SaveResult, { ok: false }>> {
  const result = await change<Uploaded>(
    profilesPage,
    "profiles_upload",
    { rows, since: sinceOf(since) },
    { ...refusals, "invalid: rows": { problem: "This sheet can't be read. Download a new one and fill it in." } },
  );
  if (!result.ok) return result;
  const { profiles, problems, recounted } = result.answer;
  return {
    ok: true,
    saved: [
      ...profiles.map(
        ({ name, is_new, saved, is_for_nobody }) =>
          `${listName(name)}${is_new ? " (new)" : ""}: ${appsAndSites(saved)}${is_for_nobody ? ". It applies to nobody yet" : ""}`,
      ),
      ...(profiles.length && since !== "today" ? [`Your ${recalculated(recounted)}.`] : []),
    ],
    problems,
  };
}

/** Answers what someone asked for at a device. Allowed, it goes on the chosen list from today on, and the device hears of it at once. */
export async function answerRequest(
  request: string,
  answer: { allow: false } | { allow: true; list: string | null; verdict: Verdict },
): Promise<SaveResult> {
  const saved = await change<{ device: string; blocks: boolean }>(
    profilesPage,
    "profile_request_answer",
    {
      request,
      allow: answer.allow,
      list: answer.allow ? answer.list : null,
      verdict: answer.allow ? answer.verdict : "productive",
    },
    {
      ...refusals,
      answered: { problem: "Someone else has answered this already." },
      "invalid: list": {
        problem: "That profile isn't there any more, or it doesn't count for them. Pick another one.",
      },
      still_held: {
        problem: "Nothing was saved: a closer profile still holds it back there. Pick that one instead.",
      },
      still_listed: {
        problem:
          "Nothing was saved: another entry on that profile still covers it, such as a part of its name. Open the profile and take that entry off.",
      },
    },
  );
  if (!saved.ok) return saved;
  const { device, blocks } = saved.answer;
  later(() => wakeDevices([device]));
  if (answer.allow) return { ok: true, done: "Allowed · it opens there within a minute" };
  return { ok: true, done: blocks ? "Declined · it stays blocked there" : "Declined" };
}

/** Whom a profile would be for. Nothing is saved. */
export async function previewCovers(items: ScopeItem[]): Promise<ScopePreview | undefined> {
  try {
    return await run<ScopePreview>(await asPerson(), "profile_preview", { items: itemsToSend(items) });
  } catch {
    // Saving checks again, so a failure here only means that there is no number to show.
    return undefined;
  }
}

/** What stands on another list, to copy it. */
export async function readEntries(which: string): Promise<Entry[] | undefined> {
  try {
    const page = await run<ProfilePage | null>(await asPerson(), "profile_read", { which });
    return page?.profile?.entries.map(({ kind, name, verdict }) => ({ kind, name, verdict }));
  } catch {
    return undefined;
  }
}

/** Which list decides about an app for someone or for a device, and why. */
export async function whoDecides(
  who: { person?: string; device?: string },
  typed: string,
): Promise<Decided | undefined> {
  try {
    return await run<Decided>(await asPerson(), "profile_decides", {
      person: who.person ?? null,
      device: who.device ?? null,
      typed,
    });
  } catch {
    return undefined;
  }
}
