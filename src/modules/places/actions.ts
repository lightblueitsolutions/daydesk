"use server";

import { phoneFrom } from "@/lib/phone";
import { change } from "@/modules/settings/server";
import { words as typedWords } from "@/modules/sign-in/server";
import { getWords } from "@/modules/words/data";
import type { SaveResult } from "@/ui/form";
import { stillInUse, type InUse } from "./in-use";

const page = "/set-locations";
const noName = { fields: { name: "Enter a name." } };

/** Changes a location, or adds one when `id` is empty. */
export async function savePlace(id: string | null, typed: FormData): Promise<SaveResult> {
  const { location } = await getWords();
  const taken = (what: string) => `Another ${location.one} already has this ${what}.`;
  return change(
    page,
    "location_save",
    {
      location_id: id,
      called: typedWords(typed, "name"),
      short: typedWords(typed, "short"),
      own_code: typedWords(typed, "code"),
      in_city: typedWords(typed, "city"),
      at_address: typedWords(typed, "address"),
      phone_number: phoneFrom(typedWords(typed, "phone")),
      zone: typedWords(typed, "zone"),
    },
    {
      "invalid: name": noName,
      "invalid: phone": { fields: { phone: "Start with the country code, such as +91 484 000 1100." } },
      "invalid: code": { fields: { code: "Use up to 15 letters, digits, dots or dashes." } },
      "duplicate: name": { fields: { name: taken("name") } },
      "duplicate: short": { fields: { short: taken("short name") } },
      "duplicate: code": { fields: { code: taken("ID") } },
    },
  );
}

export async function deletePlace(id: string): Promise<SaveResult> {
  const result = await change<InUse | null>(page, "location_deactivate", { location_id: id });
  if (result.ok && result.answer) return { ok: false, problem: stillInUse(result.answer, await getWords()) };
  return result;
}

/** Renames an area, or adds one when `id` is empty. */
export async function saveArea(id: string | null, place: string, typed: FormData): Promise<SaveResult> {
  const { location, area } = await getWords();
  return change(
    page,
    "area_save",
    { area_id: id, location_id: place, called: typedWords(typed, "name") },
    {
      "invalid: name": noName,
      "duplicate: name": { fields: { name: `This ${location.one} already has another ${area.one} with this name.` } },
    },
  );
}
