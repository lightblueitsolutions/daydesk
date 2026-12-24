import type { Metadata } from "next";
import { getMe } from "@/modules/me/data";
import { UsernameForm } from "@/modules/me/username";
import { mySessions } from "@/modules/sessions/data";
import { getMyNotifications } from "@/modules/messages/data";
import { browserMark } from "@/modules/notices/browser-mark";
import { MyMessages } from "@/modules/notices/my-rows";
import { MySessions } from "@/modules/sessions/panels";
import { getTwoFactor } from "@/modules/two-factor/data";
import { TwoFactorRows } from "@/modules/two-factor/panel";
import { getWorkMenu } from "@/modules/work/data";
import { Facts, PageHead, Panel } from "@/ui/page";

export const metadata: Metadata = { title: "My profile" };
export const instant = false;

export default async function MyProfilePage() {
  const [me, twoFactor, sessions, messages, browser, work] = await Promise.all([
    getMe(),
    getTwoFactor("/me-profile"),
    mySessions(),
    getMyNotifications(),
    browserMark(),
    getWorkMenu(),
  ]);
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
        description={`Your User ID never changes. Your username is product-wide and you can change it.${me.modules.monitoring ? " You can't change your own monitoring settings." : ""}`}
      />
      <div className="stack">
        <div className="grid g2">
          <Panel title="Account">
            <Facts facts={facts} style={{ marginBottom: 12 }} />
            <UsernameForm username={me.username} />
          </Panel>
          <Panel title="Sign-in">
            <TwoFactorRows mine={twoFactor} />
            <MyMessages
              tasks={messages.tasks}
              summary={messages.summary}
              mayHaveSummary={messages.may_have_summary}
              works={Boolean(work)}
              pushIsOn={Boolean(browser && messages.browsers.includes(browser))}
            />
          </Panel>
        </div>
        <MySessions sessions={sessions} timeZone={me.time_zone} />
      </div>
    </>
  );
}
