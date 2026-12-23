import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import type { Prints } from "./prints";

export const getPrints = async (page: number) => run<Prints>(await asPerson(), "prints_page", { page });
