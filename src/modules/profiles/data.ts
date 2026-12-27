import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import { itemsToSend, type ScopeItem, type ScopePreview } from "@/modules/scope/scope";
import type { AskedApp, ProfilePage, ProfilesPage, UsedThere } from "./list";

export const getProfiles = async () => run<ProfilesPage>(await asPerson(), "profiles_page");

/** One list: "company", the ID of a profile, or "new". Null when there is no such one, or the person doesn't see it. */
export const getProfile = async (which: string) => run<ProfilePage | null>(await asPerson(), "profile_read", { which });

/** What waits for an answer, and what was answered in the last 7 days. */
export const getRequests = async () => run<AskedApp[]>(await asPerson(), "profile_requests_page");

/** What was used where a profile counts. `items`: whom it would be for, when that isn't saved. */
export const getUsed = async (which: string, items?: ScopeItem[]) =>
  run<UsedThere>(await asPerson(), "profile_used", { which, items: items ? itemsToSend(items) : null });

/** Whom it would cover. */
export const getCovers = async (items: ScopeItem[]) =>
  run<ScopePreview>(await asPerson(), "profile_preview", { items: itemsToSend(items) });
