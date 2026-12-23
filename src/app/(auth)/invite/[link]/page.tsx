import type { Metadata } from "next";
import { connection } from "next/server";
import { serverKey } from "@/lib/database/keys";
import { ExpiredInvitation, NotOnPreviews, TooManyLinks } from "@/modules/sign-in/card";
import { openInvitation } from "@/modules/sign-in/data";
import { InvitationForm } from "@/modules/sign-in/forms";

export const metadata: Metadata = { title: "Accept invitation" };
export const instant = false;

export default async function InvitationPage({ params }: PageProps<"/invite/[link]">) {
  await connection();
  if (!serverKey()) return <NotOnPreviews title="Welcome to DayDesk" what="Invitations" />;
  const { link } = await params;
  const invitation = await openInvitation(link);
  if (invitation && "wait_seconds" in invitation) return <TooManyLinks seconds={invitation.wait_seconds} />;
  return invitation ? <InvitationForm link={link} invitation={invitation} /> : <ExpiredInvitation />;
}
