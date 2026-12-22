"use server";

import { badName, change, type Changed } from "@/modules/settings/server";
import { words as typedWords } from "@/modules/sign-in/server";
import type { SaveResult } from "@/ui/form";
import { count } from "@/lib/formats";
import type { ApproverKind } from "./data";

const page = "/set-roles";
const refusals = {
  ...badName,
  "duplicate: name": { fields: { name: "Another role already has this name." } },
  "invalid: super_admin": { problem: "The Super Admin role can't be changed." },
  not_held: { problem: "You can only give or take rights that you have yourself." },
  own_role: { problem: "Nobody changes their own monitoring settings. Ask a Super Admin." },
};

export async function copyRole(typed: FormData): Promise<Changed<string>> {
  return change<string>(
    page,
    "role_duplicate",
    { from_role: typedWords(typed, "from"), called: typedWords(typed, "name") },
    { ...refusals, not_held: { problem: "You can only copy a role whose rights you have yourself." } },
  );
}

export async function renameRole(id: string, typed: FormData): Promise<SaveResult> {
  return change(page, "role_rename", { role_id: id, called: typedWords(typed, "name") }, refusals);
}

export async function deleteRole(id: string): Promise<SaveResult> {
  const result = await change<{ people: number; deactivated: number } | null>(
    page,
    "role_delete",
    { role_id: id },
    {
      ...refusals,
      in_handover: { problem: "The hand-over of Super Admin names this role. Finish it or cancel it first." },
    },
  );
  if (!result.ok || !result.answer) return result;
  const { people, deactivated } = result.answer;
  const have = `${count(people, "person has", "people have")} this role`;
  return {
    ok: false,
    problem: `${have}${deactivated ? `, ${deactivated} of them deactivated` : ""}. Give them another role first.`,
  };
}

export async function saveRights(id: string, give: string[], take: string[]): Promise<SaveResult> {
  for (const [rights, given] of [
    [give, true],
    [take, false],
  ] as const) {
    if (!rights.length) continue;
    const result = await change(page, "role_rights_save", { role_id: id, rights, given }, refusals);
    if (!result.ok) return result;
  }
  return { ok: true };
}

export async function saveMode(id: string, mode: "background" | "interactive"): Promise<SaveResult> {
  return change(page, "role_mode_save", { role_id: id, mode }, refusals);
}

export async function saveApprover(id: string, approver: ApproverKind, person: string | null): Promise<SaveResult> {
  return change(
    page,
    "approver_save",
    { role_id: id, approver, person },
    {
      ...refusals,
      "invalid: approver": { problem: "This person can't approve any more. Pick someone else." },
    },
  );
}
