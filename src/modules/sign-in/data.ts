import "server-only";

import { createHash } from "node:crypto";
import { asServer, run } from "@/lib/database/clients";

export type Invitation = { company: string; role: string; user_number: string; username: string };

/** The invitation behind a link, or nothing when it is used, cancelled, unknown or more than 7 days old. */
export const openInvitation = (link: string) =>
  run<Invitation | null>(asServer(), "invite_open", { link_hash: createHash("sha256").update(link).digest("hex") });
