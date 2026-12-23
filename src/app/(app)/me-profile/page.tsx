import type { Metadata } from "next";
import { getChecklist } from "@/modules/checklist/data";
import { ChecklistReminder } from "@/modules/checklist/reminder";
import { getMe } from "@/modules/me/data";
import { UsernameForm } from "@/modules/me/username";
import { mySessions } from "@/modules/sessions/data";
import { BrowserAlertsRow } from "@/modules/notices/browser-alerts-row";
import { MySessions } from "@/modules/sessions/panels";
import { getTwoFactor } from "@/modules/two-factor/data";
import { TwoFactorRows } from "@/modules/two-factor/panel";
import { Facts, PageHead, Panel } from "@/ui/page";

export const metadata: Metadata = { title: "My profile" };
export const instant = false;

export default async function MyProfilePage() {
  const [me, twoFactor, sessions] = await Promise.all([getMe(), getTwoFactor("/me-profile"), mySessions()]);
  // Until the home page is there, this is the first page after the sign-in.
  const steps = me.rights.includes("masters.manage") ? await getChecklist() : undefined;
  const facts: [string, string | null, boolean?][] = [
    ["User ID", me.user_number, true],
    ["Organisation ID", me.org_id, true],
    ["Role", me.role],
    ["Reports to", me.reports_to],
    ["Mobile", me.mobile, true],
    ["Home", `${me.location} › ${me.area}`],
    ["Email", me.email],
  ];
  return (
    <>
      <PageHead
        title="My profile"
        description="Your User ID never changes. Your username is product-wide and you can change it. You can't change your own monitoring settings."
      />
      <div className="stack">
        {steps && <ChecklistReminder done={steps} />}
        <div className="grid g2">
          <Panel title="Account">
            <Facts facts={facts} style={{ marginBottom: 12 }} />
            <UsernameForm username={me.username} />
          </Panel>
          <Panel title="Sign-in">
            <TwoFactorRows mine={twoFactor} />
            <BrowserAlertsRow />
          </Panel>
        </div>
        <MySessions sessions={sessions} timeZone={me.time_zone} />
      </div>
    </>
  );
}
