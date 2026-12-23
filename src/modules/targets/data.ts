import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import type { TargetsPage } from "./targets";

export const getTargets = async (page: number, goalsPage: number) =>
  run<TargetsPage>(await asPerson(), "targets_page", { page, goals_page: goalsPage });
