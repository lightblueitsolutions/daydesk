import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import type { SearchResults } from "./search";

export const search = async (words: string) => run<SearchResults>(await asPerson(), "search_all", { words });
