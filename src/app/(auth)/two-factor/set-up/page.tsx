import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { appLink, appReady, encryptSecret, newSecret, qrCode } from "@/lib/two-factor";
import { landing, safeNext, stepPage, steps } from "@/modules/sign-in/addresses";
import { NotOnPreviews } from "@/modules/sign-in/card";
import { getTwoFactor } from "@/modules/two-factor/data";
import { SetUpAppForm, SetUpEmailForm, UsePassword } from "@/modules/two-factor/forms";

export const metadata: Metadata = { title: "Set up two-factor" };
export const instant = false;

export default async function SetUpPage({ searchParams }: PageProps<"/two-factor/set-up">) {
  const asked = await searchParams;
  const next = safeNext(String(asked.next ?? ""));
  const going = { next, site: String(asked.site ?? "") };
  const mine = await getTwoFactor(next);
  if (!mine.may_set_up) redirect(landing(next));
  // Changing it asks for a fresh code by the old way first.
  if (mine.method && !mine.fresh) redirect(stepPage(steps.code, { ...going, then: "set-up" }));

  // One mailbox can't be both steps.
  const byEmail = mine.email && mine.first_step === "password";
  const byApp = mine.app && appReady();
  const reason =
    mine.second_step === null
      ? "A code after your password keeps your account safe when someone learns your password."
      : mine.first_step === "email_code"
        ? "Your role asks for a second step. You signed in with an emailed code, so the second step is an app."
        : "Your role asks for a second step after your password. Nothing else opens until it is set up.";
  const shared = { reason, going, otherWay: byApp && byEmail };
  if (byEmail && (asked.by === "email" || !byApp)) return <SetUpEmailForm {...shared} address={mine.address} />;
  if (!mine.app) return <UsePassword />;
  if (!byApp) return <NotOnPreviews title="Set up two-factor" what="Authenticator apps" />;

  const secret = newSecret();
  return (
    <SetUpAppForm
      {...shared}
      secret={encryptSecret(secret, mine.user_id)}
      typedKey={secret.match(/.{4}/g)!.join(" ")}
      qr={qrCode(appLink(secret, mine.username))}
    />
  );
}
