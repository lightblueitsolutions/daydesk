"use server";

import { change } from "@/modules/settings/server";
import { words as typedWords } from "@/modules/sign-in/server";
import { getWords } from "@/modules/company/mine";
import type { SaveResult } from "@/ui/form";

/** Changes a team, or adds one when `id` is empty. */
export async function saveTeam(id: string | null, typed: FormData): Promise<SaveResult> {
  const { team } = await getWords();
  return change(
    "/set-teams",
    "team_save",
    {
      team_id: id,
      called: typedWords(typed, "name"),
      about_it: typedWords(typed, "about"),
      manager: typedWords(typed, "manager") || null,
    },
    {
      "invalid: name": { fields: { name: "Enter a name." } },
      "invalid: manager": { fields: { manager: `This person can't run a ${team.one}. Pick someone else.` } },
      "duplicate: name": { fields: { name: `Another ${team.one} already has this name.` } },
    },
  );
}
