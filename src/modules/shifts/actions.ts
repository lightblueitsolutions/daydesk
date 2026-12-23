"use server";

import { getWords } from "@/modules/company/mine";
import { change } from "@/modules/settings/server";
import { words } from "@/modules/sign-in/server";
import type { SaveResult } from "@/ui/form";

const page = "/mon-shifts";
/** A number, or nothing for anything else, which the database then refuses by the name of its box. */
const number = (typed: FormData, box: string) =>
  /^\d{1,4}$/.test(words(typed, box)) ? Number(words(typed, box)) : null;

/** Changes a shift, or adds one to the chosen team when `id` is empty. */
export async function saveShift(id: string | null, typed: FormData): Promise<SaveResult> {
  const { team } = await getWords();
  return change(
    page,
    "shift_save",
    {
      shift_id: id,
      team: id ? null : words(typed, "team"),
      called: words(typed, "name"),
      starts: words(typed, "starts"),
      ends: words(typed, "ends"),
      grace: number(typed, "grace"),
    },
    {
      "invalid: name": { fields: { name: "Enter a name of 2 to 40 letters." } },
      "invalid: starts": { fields: { starts: "Enter a time, such as 09:30." } },
      "invalid: ends": { fields: { ends: "Enter a time, such as 18:30. It can't be the same as the start." } },
      "invalid: grace": { fields: { grace: "Enter 0 to 120 minutes." } },
      "duplicate: starts": { fields: { starts: `This ${team.one} already has a shift that starts then.` } },
      limit_reached: { problem: `A ${team.one} can have 10 shifts.` },
    },
  );
}

export async function removeShift(id: string): Promise<SaveResult> {
  return change(page, "shift_remove", { shift_id: id });
}

export async function saveBreaks(typed: FormData): Promise<SaveResult> {
  const boxes = ["lunch", "short_breaks", "short_minutes", "total", "grace"];
  return change(
    page,
    "break_save",
    { changes: { ...Object.fromEntries(boxes.map((box) => [box, number(typed, box)])), alert: typed.has("alert") } },
    {
      "invalid: lunch": { fields: { lunch: "Enter 15 to 120 minutes." } },
      "invalid: short_breaks": { fields: { short_breaks: "Enter 0 to 10." } },
      "invalid: short_minutes": { fields: { short_minutes: "Enter 5 to 19 minutes." } },
      "invalid: total": { fields: { total: "Enter 15 to 240 minutes." } },
      "invalid: grace": { fields: { grace: "Enter 0 to 60 minutes." } },
    },
  );
}
