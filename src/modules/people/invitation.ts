import "server-only";

import { randomBytes } from "node:crypto";
import { siteHost } from "@/lib/database/visitor";
import { sendDirect } from "@/modules/messages/send";
import { siteAddress } from "@/modules/sign-in/addresses";

export const newLink = () => randomBytes(32).toString("base64url");

export type Invited = { email: string; first_name: string; company: string };

export async function sendInvitation(to: Invited, link: string) {
  const address = `${siteAddress("monitor", await siteHost())}/invite/${link}`;
  await sendDirect({
    event: "user.invited",
    to: { email: to.email, name: to.first_name },
    values: { company_name: to.company, link: address, code_expiry: "7 days" },
  });
}
