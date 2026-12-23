import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import type { Kind } from "./kinds";

/** What this person may import. */
export const getImports = async () => run<Kind[]>(await asPerson(), "import_choices");
