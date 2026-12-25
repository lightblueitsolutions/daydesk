import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { siteHost } from "@/lib/database/visitor";
import { AppFrame } from "@/frame/app-frame";
import type { FrameProps } from "@/frame/types";
import { dayOf } from "@/lib/dates";
import { countAlerts } from "@/modules/alerts/data";
import { countStepsLeft } from "@/modules/checklist/data";
import { getMe } from "@/modules/me/data";
import { ModulesProvider } from "@/modules/me/modules";
import { getBell } from "@/modules/notices/bell-data";
import { getNotices } from "@/modules/notices/data";
import { getPrivateTime } from "@/modules/private-time/data";
import { countDevicesToSettle } from "@/modules/devices/data";
import { mayOpenDevices } from "@/modules/devices/device";
import { countSchedules } from "@/modules/reports/data";
import { getPlacesMenu } from "@/modules/overview/data";
import { summaryPage } from "@/modules/overview/overview";
import { signOut } from "@/modules/sign-in/actions";
import {
  arrivedCookie,
  firstPage,
  lastSiteCookie,
  siteAddress,
  siteAt,
  stepPage,
  steps,
} from "@/modules/sign-in/addresses";
import { getWorkMenu } from "@/modules/work/data";
import { WordsProvider } from "@/modules/words/context";
import { getMyCompany, getWords } from "@/modules/company/mine";

// Every page behind the sign-in waits for the person it belongs to.
export const instant = false;

export default async function AppLayout({ children }: { children: ReactNode }) {
  const [me, host, jar, messages, company, words, work, bell, privateTimes, places] = await Promise.all([
    getMe(),
    siteHost(),
    cookies(),
    getNotices(),
    getMyCompany(),
    getWords(),
    getWorkMenu(),
    getBell(),
    getPrivateTime(),
    getMe().then(({ rights }) => (mayOpenDevices(rights) ? getPlacesMenu() : [])),
  ]);
  const mayMonitor = me.rights.includes("monitoring.view");
  const seesDevices = mayOpenDevices(me.rights);
  const modules: FrameProps["modules"] = [
    ...(mayMonitor
      ? [
          {
            key: "mon",
            label: "Monitor",
            icon: "screen" as const,
            href: `${siteAddress("monitor", host)}${summaryPage}`,
          },
        ]
      : []),
    ...(work
      ? [
          {
            key: "work",
            label: "Work",
            icon: "board" as const,
            href: `${siteAddress("work", host)}${me.oversees ? "/work-home" : "/work-my"}`,
          },
        ]
      : []),
  ];
  const reminders: FrameProps["reminders"] = [
    ...(me.two_factor_by
      ? [
          {
            text: `Two-factor becomes required for your role on ${dayOf(me.two_factor_by, me.time_zone)}.`,
            href: stepPage(steps.setUp),
            label: "Set it up",
          },
        ]
      : []),
    ...(me.no_backup_codes
      ? [
          {
            text: "You have no backup codes left. Without one, losing your phone locks you out.",
            href: "/me-profile",
            label: "Make new codes",
          },
        ]
      : []),
    ...(me.handover
      ? [
          {
            text: "Super Admin is being handed over. Your code is still missing.",
            href: "/set-handover",
            label: "Enter your code",
          },
        ]
      : []),
  ];
  const arrived = jar.get(arrivedCookie)?.value;
  return (
    <WordsProvider words={words}>
      <ModulesProvider modules={me.modules}>
        <AppFrame
          home={firstPage}
          company={me.company}
          modules={modules}
          module={mayMonitor && (!work || siteAt(host, jar.get(lastSiteCookie)?.value) === "monitor") ? "mon" : "work"}
          timeZone={me.time_zone}
          person={{
            name: me.name,
            shownAs: [me.shown_as, me.employee_id].filter(Boolean).join(" · "),
            role: me.role,
            profile: "/me-profile",
          }}
          rights={me.rights}
          fullName={company.name}
          reminders={reminders}
          announcements={{ messages, closed: (jar.get("closed-banners")?.value ?? "").split(",") }}
          username={me.username}
          userNumber={me.user_number}
          monitors={mayMonitor}
          // Not waited for: the page must not hang on a number in the menu.
          devicesToSettle={seesDevices ? countDevicesToSettle() : undefined}
          places={places}
          myDay={me.my_day}
          mayHaveAi={me.may_have_ai}
          alerts={me.my_day || me.rights.includes("alerts.view") ? countAlerts() : undefined}
          work={work}
          bell={bell}
          privateTimes={privateTimes}
          schedules={me.rights.includes("reports.schedule") ? countSchedules() : undefined}
          stepsLeft={me.rights.includes("masters.manage") ? countStepsLeft() : undefined}
          arrived={arrived && `Signed in as ${me.name}`}
          signOut={signOut}
        >
          {children}
        </AppFrame>
      </ModulesProvider>
    </WordsProvider>
  );
}
