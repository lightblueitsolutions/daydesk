"use server";

import { getWords } from "@/modules/company/mine";
import { change } from "@/modules/settings/server";
import { words } from "@/modules/sign-in/server";
import type { SaveResult } from "@/ui/form";
import { targetsPage } from "./targets";

/** Saves what is expected of a person, a team or a role from today on. Empty boxes take a target away. */
export async function saveTarget(typed: FormData): Promise<SaveResult> {
  const { task } = await getWords();
  const [one, more] = [task.one, task.many];
  const saved = await change(
    targetsPage,
    "target_save",
    {
      typed: Object.fromEntries(
        ["for", "who", "worked", "productive", "tasks"].map((name) => [name, words(typed, name)]),
      ),
    },
    {
      not_yours: { problem: "You can't set a target for them." },
      "invalid: who": { fields: { who: "Choose who it is for." } },
      "invalid: worked": { fields: { worked: "Enter hours from 1 to 168." } },
      "invalid: productive": {
        fields: { productive: "Enter hours from 1 to 168, and no more than the worked hours." },
      },
      // words-ok: the name of the box
      "invalid: tasks": {
        fields: {
          tasks: `Write it like "20 ${more} a month", "8 design ${more} a month" or "GST ${more} by the 11th". It counts each ${one} that is due in the month.`,
        },
      },
    },
  );
  return saved.ok ? { ok: true } : saved;
}
