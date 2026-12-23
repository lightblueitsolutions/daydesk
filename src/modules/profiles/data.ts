import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import type { ProfileList } from "./list";

/** Nothing when the team has no list, or isn't one that the person may see. */
export const getProfileList = async (team: string | null, page: number) =>
  run<ProfileList | null>(await asPerson(), "profile_page", { team, page });
