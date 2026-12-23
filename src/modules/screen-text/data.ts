import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import type { Found } from "./found";

export const findText = async (words: string, page: number) =>
  run<Found>(await asPerson(), "screen_text_search", { words, page });
