"use server";

import { asPerson, run } from "@/lib/database/clients";
import { itemsToSend, type ScopeItem } from "@/modules/scope/scope";
import { change } from "@/modules/settings/server";
import { count } from "@/lib/formats";
import type { SaveResult } from "@/ui/form";
import { rulesPage, type RulePreview, type RuleWords } from "./rules";

const where = {
  trigger: "What triggers it is not filled in rightly (block 2).",
  scope: "Something that was picked is gone. Look at who it applies to (block 3).",
  valid: "The last day is over, or two conditions can't both be true (block 4).",
  actions: "Something about the actions can't be used. Look at the people and the numbers (block 5).",
};

/** Saves a rule. `id` is empty for a new one. */
export async function saveRule(id: string | null, name: string, rule: RuleWords): Promise<SaveResult> {
  const { push_users, email_to, ...rest } = rule.actions;
  const typed = {
    ...rule,
    name,
    scope: itemsToSend(rule.scope),
    actions: {
      ...rest,
      ...(push_users && { push_users: push_users.map((one) => one.id) }),
      ...(email_to && { email_to: email_to.map((one) => ("user" in one ? { user: one.user } : { email: one.email })) }),
    },
  };
  const saved = await change<{ offline: number }>(
    rulesPage,
    "rule_save",
    { rule: id, typed },
    {
      "invalid: name": { problem: "Give the rule a name of up to 80 letters." },
      ...Object.fromEntries(Object.entries(where).map(([part, problem]) => [`invalid: ${part}`, { problem }])),
      limit_reached: { problem: "A company can have 100 rules. Delete one that you no longer need." },
    },
  );
  if (!saved.ok) return saved;
  const { offline } = saved.answer;
  return {
    ok: true,
    done: offline
      ? `Rule saved, but ${count(offline, "device is", "devices are")} offline and will get it when ${offline === 1 ? "it reconnects" : "they reconnect"}.`
      : "Rule saved · active on devices within 1 minute",
  };
}

export const switchRule = async (id: string, is_on: boolean): Promise<SaveResult> =>
  change(rulesPage, "rule_toggle", { rule: id, is_on });
export const deleteRule = async (id: string): Promise<SaveResult> => change(rulesPage, "rule_delete", { rule: id });

/** Whom it would cover and how often it would have fired. Nothing is saved. */
export async function previewRule(
  type: string | undefined,
  trigger: unknown,
  scope: ScopeItem[],
): Promise<RulePreview | undefined> {
  try {
    return await run<RulePreview>(await asPerson(), "rule_preview", {
      type: type ?? null,
      trigger,
      items: itemsToSend(scope),
    });
  } catch {
    // Saving checks again, so a failure here only means that there are no numbers to show.
    return undefined;
  }
}
