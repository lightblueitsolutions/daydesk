import "server-only";

import { asPerson, refusedWith, run } from "@/lib/database/clients";
import type { RulePage, RulesPage } from "./rules";

export const getRules = async () => run<RulesPage>(await asPerson(), "rules_page");
/** One rule, or what the page for a new one needs. Null when there is no such rule. */
export async function getRule(number?: string) {
  try {
    return await run<RulePage>(await asPerson(), "rule_page", { number: number ?? null });
  } catch (error) {
    if (refusedWith(error, "not_found")) return null;
    throw error;
  }
}
