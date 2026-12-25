import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import type { ProfilePage, ProfilesPage, Unlisted } from "./list";

export const getProfiles = async () => run<ProfilesPage>(await asPerson(), "profiles_page");

/** One list: "company", the ID of a profile, or "new". Null when there is no such one, or the person doesn't see it. */
export const getProfile = async (which: string) => run<ProfilePage | null>(await asPerson(), "profile_read", { which });

export const getUnlisted = async (search: string, page: number) =>
  run<Unlisted>(await asPerson(), "profiles_unlisted", { search, page });
