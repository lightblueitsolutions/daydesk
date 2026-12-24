import type { Metadata } from "next";
import { getRolesTwoFactor, getSignInRules } from "@/modules/security/data";
import { AutoSignOut, Passwords, TwoFactorByRole } from "@/modules/security/panels";
import { everyonesSessions } from "@/modules/sessions/data";
import { EveryonesSessions } from "@/modules/sessions/panels";
import { openSettings } from "@/modules/settings/server";
import { PageHead } from "@/ui/page";

export const metadata: Metadata = { title: "Security and Sign-in" };
export const instant = false;

export default async function SecurityPage({ searchParams }: PageProps<"/set-security">) {
  const [me, asked] = await Promise.all([openSettings("/set-security"), searchParams]);
  const find = String(asked.find ?? "").trim();
  const [roles, rules, sessions] = await Promise.all([
    getRolesTwoFactor(),
    getSignInRules(),
    me.may("sessions.manage") ? everyonesSessions(find) : undefined,
  ]);
  return (
    <>
      <PageHead
        title="Security and Sign-in"
        description={`One sign-in for ${[me.modules.monitoring && "monitor.daydesk.in", me.modules.work && "work.daydesk.in"].filter(Boolean).join(" and ")}.`}
      />
      <div className="stack">
        <div className="grid g2">
          <TwoFactorByRole roles={roles} mayChange={me.may("roles.manage")} superAdmin={me.super_admin} />
          <Passwords rules={rules} mayChange={me.may("company.manage")} />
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
