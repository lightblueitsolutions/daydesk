import "server-only";

import { createHash } from "node:crypto";
import { asServer, run } from "@/lib/database/clients";
import { visitorAddress } from "@/lib/database/visitor";

export type Invitation = { company: string; role: string; user_number: string; username: string };

/** Someone who tried many links that don't exist waits a while, and hears nothing about any link until then. */
export type Waits = { wait_seconds: number };

/** The invitation behind a link, or nothing when it is used, cancelled, unknown or more than 7 days old. */
export const openInvitation = async (link: string) =>
  run<Invitation | Waits | null>(asServer(), "invite_open", {
    link_hash: createHash("sha256").update(link).digest("hex"),
    from_ip: await visitorAddress(),
  });
