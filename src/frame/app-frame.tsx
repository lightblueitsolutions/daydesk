"use client";

import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { importPage } from "@/modules/import/kinds";
import { useModules } from "@/modules/me/modules";
import type { Bell } from "@/modules/notices/bell";
import { placesPage } from "@/modules/overview/overview";
import { timerIn, type PrivateTimes } from "@/modules/private-time/private-time";
import { reportsPage, schedulesPage, scorecardPage } from "@/modules/reports/reports";
import { settingsFor, settingsHome } from "@/modules/settings/pages";
import { forgetArrival, rememberSite } from "@/modules/sign-in/addresses";
import { useTerms } from "@/modules/words/context";
import { TimerContext, useTimerNow } from "@/modules/work/timer-now";
import type { WorkMenu } from "@/modules/work/work";
import { showToast } from "@/ui/toast";
import { appMenu, type MenuFacts } from "./app-menu";
import { Frame } from "./frame";
import { notFound, placeOf } from "./places";
import { RecordNameContext } from "./record-name";
import type { FrameProps } from "./types";
import { useBell } from "./use-bell";
import { usePrivateTime } from "./use-private-time";

/** The frame around the page that is open. It stays in place while the person moves between pages. */
export function AppFrame({
  monitors,
  devicesToSettle,
  schedules,
  myDay,
  mayHaveAi,
  alerts,
  stepsLeft,
  work,
  bell,
  rights,
  arrived,
  privateTimes,
  children,
  ...frame
}: Omit<FrameProps, "menu" | "place" | "settings" | "notices" | "search" | "privateTimes" | "logsTime"> &
  Omit<MenuFacts, "has"> & {
    monitors: boolean;
    work?: WorkMenu | null;
    bell: Bell | undefined;
    privateTimes: PrivateTimes | undefined;
    /** What to say once, right after the sign-in. */
    arrived?: string;
    children: ReactNode;
  }) {
  const path = usePathname();
  const [record, setRecord] = useState<{ path: string; name: string }>();
  const words = useTerms();
  const notices = useBell(bell, frame.timeZone, words);
  const privateNow = usePrivateTime(privateTimes, Boolean(myDay));
  const timerNow = useTimerNow(work?.timer);
  const timer = useMemo(() => timerIn(timerNow, privateNow), [timerNow, privateNow]);
  const has = useModules();
  const here = placeOf(path, words);
  const hasSettings = settingsFor(rights).length > 0;
  const inUse = frame.modules.find((one) => one.key === frame.module) ?? frame.modules[0];
  const ownModule = inUse?.key as "mon" | "work" | undefined;
  // Someone who only takes over Super Admin sees none of the settings yet.
  const asked = here.menu === "module" || (here.menu === "settings" && !hasSettings) ? ownModule : here.menu;
  // The page then says that it doesn't exist, and the menu around it mustn't say otherwise.
  const { link } = here;
  const closed =
    link === "/set-audit"
      ? !rights.includes("audit.view")
      : link === "/me-ai"
        ? !mayHaveAi
        : link === reportsPage || link === scorecardPage
          ? !rights.includes("reports.view") || (link === scorecardPage && !monitors)
          : link === schedulesPage || link === importPage
            ? !rights.includes(link === importPage ? "masters.manage" : "reports.schedule")
            : link === "/set-checklist"
              ? !stepsLeft
              : asked === "work"
                ? !work
                : asked === "mon" && !(link === "/mon-all-devices" || link === placesPage ? devicesToSettle : monitors);
  const area = closed ? ownModule : asked;
  const place = closed ? notFound : { ...here, title: record?.path === path ? record.name : here.title };
  // Monitor and Work share one address everywhere but on the live site, so the page itself says which one it is.
  const inModule = area === "work" || area === "mon" ? area : frame.module;
  useEffect(() => {
    // Someone with both comes back to this one from plain daydesk.in. Reports and the like belong to neither.
    if (!closed && (here.menu === "work" || here.menu === "mon"))
      rememberSite(here.menu === "work" ? "work" : "monitor");
  }, [closed, here.menu]);
  useEffect(() => {
    if (!arrived) return;
    showToast(arrived);
    forgetArrival();
  }, [arrived]);
  return (
    <TimerContext value={timer}>
      <Frame
        {...frame}
        {...notices}
        privateTimes={privateNow}
        logsTime={Boolean(work)}
        module={inModule}
        settings={hasSettings ? settingsHome : undefined}
        search={
          monitors
            ? { hint: ["Search people", "devices", ...(work ? [words.task.many] : [])].join(", ") }
            : work
              ? { hint: `Search ${words.task.many}` }
              : undefined
        }
        reminders={frame.reminders?.filter((reminder) => reminder.href !== path)}
        place={place}
        menu={appMenu(
          area,
          {
            ...{ modules: frame.modules, module: inModule, has, rights, myDay, mayHaveAi },
            ...{ alerts, devicesToSettle, schedules, stepsLeft, work },
          },
          words,
        )}
      >
        <RecordNameContext value={setRecord}>{children}</RecordNameContext>
      </Frame>
    </TimerContext>
  );
}
