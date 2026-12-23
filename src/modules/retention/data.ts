import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import type { Kept, Kind } from "./retention";

export const getRetention = async () => run<{ months: Kept; may_change: boolean }>(await asPerson(), "retention_page");
/** For the words on a page that shows this kind of data, in months. */
export const getKeptFor = async (kind: Kind) => run<number>(await asPerson(), "kept_for", { kind });
