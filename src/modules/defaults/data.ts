import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import type { Defaults } from "./defaults";

export const getDefaults = async () => run<Defaults>(await asPerson(), "company_defaults");
