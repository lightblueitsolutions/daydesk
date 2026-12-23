import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { siteHost } from "@/lib/database/visitor";
import { AppFrame } from "@/frame/app-frame";
import type { FrameProps } from "@/frame/types";
import { dayOf } from "@/lib/dates";
import { countStepsLeft } from "@/modules/checklist/data";
import { getMe } from "@/modules/me/data";
import { getNotices } from "@/modules/notices/data";
import { countPcsToSettle } from "@/modules/pcs/data";
import { mayOpenPcs } from "@/modules/pcs/pc";
import { signOut } from "@/modules/sign-in/actions";
import { arrivedCookie, firstPage, siteAddress, stepPage, steps } from "@/modules/sign-in/addresses";
import { WordsProvider } from "@/modules/words/context";
import { getMyCompany, getWords } from "@/modules/company/mine";

// Every page behind the sign-in waits for the person it belongs to.
export const instant = false;

export default async function AppLayout({ children }: { children: ReactNode }) {
  const [me, host, jar, messages, company, words] = await Promise.all([
    getMe(),
    siteHost(),
    cookies(),
    getNotices(),
    getMyCompany(),
    getWords(),
  ]);
  const mayMonitor = me.rights.includes("monitoring.view");
  const seesPcs = mayOpenPcs(me.rights);
  const modules: FrameProps["modules"] = [
    ...(mayMonitor
      ? [
          {
            key: "mon",
            label: "Monitor",
            icon: "screen" as const,
            href: `${siteAddress("monitor", host)}${seesPcs ? "/mon-pcs" : "/mon-people"}`,
          },
        ]
      : []),
    { key: "work", label: "Work", icon: "board", href: `${siteAddress("work", host)}${firstPage}` },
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
    <AppFrame
      home={firstPage}
      company={me.company}
      modules={modules}
      module={mayMonitor && !host.startsWith("work.") ? "mon" : "work"}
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
      pcsToSettle={seesPcs ? countPcsToSettle() : undefined}
      stepsLeft={me.rights.includes("masters.manage") ? countStepsLeft() : undefined}
      arrived={
        arrived &&
        `Signed in as ${me.name}${arrived === "work-instead" ? " · Monitoring is not part of this role, so Work opened" : ""}`
      }
      signOut={signOut}
    >
      <WordsProvider words={words}>{children}</WordsProvider>
    </AppFrame>
  );
}
