import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getMe } from "@/modules/me/data";
import { getRolesTwoFactor, getSignInRules } from "@/modules/security/data";
import { AutoSignOut, Passwords, TwoFactorByRole } from "@/modules/security/panels";
import { everyonesSessions } from "@/modules/sessions/data";
import { EveryonesSessions } from "@/modules/sessions/panels";
import { firstPage } from "@/modules/sign-in/addresses";
import { PageHead } from "@/ui/page";

export const metadata: Metadata = { title: "Security and Sign-in" };
export const instant = false;

export default async function SecurityPage({ searchParams }: PageProps<"/set-security">) {
  const [me, asked] = await Promise.all([getMe(), searchParams]);
  const may = (right: string) => me.rights.includes(right);
  if (!may("company.view")) redirect(firstPage);
  const find = String(asked.find ?? "").trim();
  const [roles, rules, sessions] = await Promise.all([
    getRolesTwoFactor(),
    getSignInRules(),
    may("sessions.manage") ? everyonesSessions(find) : undefined,
  ]);
  return (
    <>
      <PageHead title="Security and Sign-in" description="One sign-in for monitor.daydesk.in and work.daydesk.in." />
      <div className="stack">
        <div className="grid g2">
          <TwoFactorByRole roles={roles} mayChange={may("roles.manage")} superAdmin={me.super_admin} />
          <Passwords rules={rules} mayChange={may("company.manage")} />
        </div>
        {sessions && (
          <>
            <AutoSignOut rules={rules} />
            <EveryonesSessions sessions={sessions} timeZone={me.time_zone} find={find} />
          </>
        )}
      </div>
    </>
  );
}
