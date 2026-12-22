import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { serverKey } from "@/lib/database/keys";
import { landing, safeNext, stepPage, steps } from "@/modules/sign-in/addresses";
import { NotOnPreviews } from "@/modules/sign-in/card";
import { getTwoFactor } from "@/modules/two-factor/data";
import { BackupCodeForm, UsePassword, VerifyForm } from "@/modules/two-factor/forms";

export const metadata: Metadata = { title: "Two-factor code" };
export const instant = false;

export default async function TwoFactorPage({ searchParams }: PageProps<"/two-factor">) {
  const asked = await searchParams;
  const next = safeNext(String(asked.next ?? ""));
  const going = { next, site: String(asked.site ?? ""), then: String(asked.then ?? "") };
  const mine = await getTwoFactor(next);
  if (!mine.method) redirect(mine.second_step ? stepPage(steps.setUp, going) : landing(next));
  if (!serverKey()) return <NotOnPreviews title="Two-factor code" what="Codes" />;
  if (asked.by === "backup" && mine.backup_codes !== null) return <BackupCodeForm going={going} />;
  if (mine.method === "email" && mine.first_step === "email_code") return <UsePassword />;
  return (
    <VerifyForm
      by={mine.method}
      username={mine.username}
      address={mine.address}
      sent={asked.by === "sent"}
      rememberDays={mine.second_step ? mine.remember_days : 0}
      hasBackupCodes={mine.backup_codes !== null}
      going={going}
    />
  );
}
