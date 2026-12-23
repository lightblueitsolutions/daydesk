"use server";

import { change } from "@/modules/settings/server";
import { words as typedWords } from "@/modules/sign-in/server";
import type { FormAnswer, SaveResult } from "@/ui/form";
import { pluralOf, renamable } from "./words";

const page = "/set-terms";
const wrongLength = "Couldn't save. The word can be 1 to 30 letters.";

/** Saves the customer's words. An empty box goes back to DayDesk's own word. */
export async function saveWords(_last: FormAnswer, typed: FormData): Promise<FormAnswer> {
  const own = renamable.map((word) => {
    const singular = typedWords(typed, word);
    const plural = typedWords(typed, `${word}-many`);
    return { word, singular, plural: singular && (plural || pluralOf(singular)), guessed: !plural };
  });
  const asTyped = Object.fromEntries([...typed].filter((box): box is [string, string] => typeof box[1] === "string"));
  const long = own.find(({ singular, plural, guessed }) => guessed && singular.length <= 30 && plural.length > 30);
  if (long) {
    const problem = "This word is long, so type it for several too, in 1 to 30 letters.";
    return { problem, fields: { [`${long.word}-many`]: problem }, typed: asTyped };
  }
  const saved = await change(
    page,
    "terms_save",
    { words: Object.fromEntries(own.map(({ word, singular, plural }) => [word, { singular, plural }])) },
    Object.fromEntries(
      own.map(({ word, singular }) => [
        `invalid: ${word}`,
        { problem: wrongLength, fields: { [singular.length > 30 ? word : `${word}-many`]: wrongLength } },
      ]),
    ),
  );
  if (!saved.ok) return { problem: saved.problem, fields: saved.fields, typed: asTyped };
  return { done: "Saved · every screen now uses your words" };
}

export async function resetWords(): Promise<SaveResult> {
  return change(page, "terms_save", { words: Object.fromEntries(renamable.map((word) => [word, {}])) });
}
