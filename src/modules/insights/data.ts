import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import type { Insights } from "./insights";

/** The flags and scores of everyone whom the signed-in person may see, except their own. 50 scores at a time. */
export const getInsights = async (page: number) => run<Insights>(await asPerson(), "insights_page", { page });
