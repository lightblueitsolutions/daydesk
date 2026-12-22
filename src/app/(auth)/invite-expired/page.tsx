import type { Metadata } from "next";
import { ExpiredInvitation } from "@/modules/sign-in/card";

export const metadata: Metadata = { title: "Invitation expired" };

export default function InvitationExpiredPage() {
  return <ExpiredInvitation />;
}
