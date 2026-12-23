import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import type { Clips } from "./clips";

export const getClips = async (page: number) => run<Clips>(await asPerson(), "recordings_list", { page });
