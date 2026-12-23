import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import type { UninstallRequests } from "./uninstall";

export const getUninstallRequests = async (page: number) =>
  run<UninstallRequests>(await asPerson(), "uninstall_list", { page });
