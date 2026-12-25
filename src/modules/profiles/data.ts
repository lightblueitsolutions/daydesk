import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import type { ProfileList } from "./list";

/** `team` is whose list it is: a team, a profile, or nobody for the company's. No answer when there is no such list, or it
 * isn't one that the person may see. */
export const getProfileList = async (team: string | null, page: number) =>
  run<ProfileList | null>(await asPerson(), "profile_page", { team, page });
