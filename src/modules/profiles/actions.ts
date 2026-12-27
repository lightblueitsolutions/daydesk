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
  type Decided,
  type EntryChange,
  type Problem,
  type SheetRow,
  type Since,
  type Uploaded,
  type UsedThere,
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

/** `since` only comes from our own buttons, but anyone can send anything. */
const sinceOf = (asked: unknown): Since => sinces.find((since) => since === asked) ?? "today";

/** One list to save. `rule`: a new rule for what is unproductive there. */
export type Job = {
  which: string;
  typed: { name?: string; scope?: ScopeItem[]; changes: EntryChange[] };
  rule?: { name: string; minutes: number; actions: Record<string, unknown> };
};
type Made = { recounted: boolean; lists: { id: string | null; name: string | null; rule: string | null }[] };

/** Saves any number of lists, all of them or none. Only what changed is sent. What is picked now goes off the profile that had it. */
export async function saveLists(jobs: Job[], since: Since): Promise<SaveResult> {
  const saved = await change<Made>(
    profilesPage,
    "profiles_set_up",
    {
      jobs: jobs.map(({ which, typed, rule }) => ({
        which,
        moves: typed.scope !== undefined,
        typed: {
          ...(typed.name !== undefined && { name: typed.name }),
          ...(typed.scope && { scope: itemsToSend(typed.scope) }),
          changes: typed.changes,
        },
        ...(rule && { rule }),
      })),
      since: sinceOf(since),
    },
    {
      ...refusals,
      ...(jobs.some(({ typed }) => typed.changes.length > 0) && {
        "invalid: name": {
          problem: "The profile needs a name of 2 to 60 letters, and each app or website at most 120.",
        },
      }),
    },
  );
  if (!saved.ok) return saved;
  const { recounted, lists } = saved.answer;
  const [one] = lists;
  return {
    ok: true,
    done: `${lists.length === 1 ? `${listName(one!.name)} is saved` : `${lists.length} profiles are saved`} · ${since === "today" ? "it counts from today on" : recalculated(recounted)}`,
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

/** Takes in a sheet of the kind that DayDesk gave out until 27 December 2026: any number of profiles at once. Rows that can't be read are named, and the rest is saved. */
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

/** What was used there, for whom someone has just ticked. */
export async function usedThere(which: string, items: ScopeItem[]): Promise<UsedThere | undefined> {
  try {
    return await run<UsedThere>(await asPerson(), "profile_used", { which, items: itemsToSend(items) });
  } catch {
    return undefined;
  }
}

export type Where = { person?: string; device?: string; area?: string; team?: string; everyone?: true };
/** What an app or a website counts as somewhere, and which profile says so. */
export async function whatCounts(where: Where, typed: string): Promise<Decided | undefined> {
  try {
    return await run<Decided>(await asPerson(), "profile_decides", {
      ...{ person: where.person ?? null, device: where.device ?? null, typed },
      ...{ area: where.area ?? null, team: where.team ?? null, everyone: where.everyone ?? false },
    });
  } catch {
    return undefined;
  }
}
