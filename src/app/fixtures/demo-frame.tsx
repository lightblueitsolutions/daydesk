import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { appMenu, type MenuFacts } from "@/frame/app-menu";
import { Frame } from "@/frame/frame";
import { productWords } from "@/modules/words/words";
import { TimerContext } from "@/modules/work/timer-now";
import type { TimerNow } from "@/modules/work/timer";
import type { FrameProps } from "@/frame/types";

async function signOut() {
  "use server";
  redirect("/");
}

const at = "11:40";

const demo = {
  home: "/mon-home",
  company: "Demo Exports",
  modules: [
    { key: "mon", label: "Monitor", icon: "screen", href: "/mon-home" },
    { key: "work", label: "Work", icon: "board", href: "/work-home" },
  ],
  search: { hint: "Search people, devices, tasks" },
  timeZone: "Asia/Kolkata",
  settings: "/set-home",
  person: { name: "Arjun Menon", shownAs: "Arjun · DEX-0101", role: "Super Admin", profile: "/me-profile" },
  announcements: {
    messages: [{ id: "BN-3", text: "Scheduled maintenance on Sun 27 Dec, 01:00–02:00 IST. DayDesk may be slow." }],
    closed: [],
  },
  notices: [
    {
      id: "1",
      title: "Task assigned: P001-TSK-006",
      detail: "Arrange cargo insurance · due 27 Dec",
      href: "/task-P001-TSK-006",
      kind: "accent",
      at,
    },
    {
      id: "2",
      title: "@mention on P001-TSK-004",
      detail: 'Karthik Iyer: "@Meera can you check the HS codes?"',
      href: "/task-P001-TSK-004",
      kind: "accent",
      at,
    },
    {
      id: "3",
      title: "Timesheets to approve",
      detail: "12 waiting for week 14–20 Dec",
      href: "/work-timesheets",
      kind: "warning",
      at,
    },
    {
      id: "4",
      title: "Failed device sign-ins",
      detail: "3 failed sign-ins on DEV-022 at 09:14",
      href: "/mon-alerts",
      kind: "danger",
      at,
    },
    {
      id: "5",
      title: "Possible other user",
      detail: "Typing 71 WPM vs usual 34 WPM; hours 19:00–22:10 vs usual 09:30–18:30",
      href: "/mon-alerts",
      kind: "danger",
      at,
    },
    {
      id: "6",
      title: "Tampering",
      detail: "Program on DEV-016 was stopped 3 times today",
      href: "/mon-alerts",
      kind: "danger",
      at,
    },
    {
      id: "7",
      title: "3 devices are waiting for a seat",
      detail: "Request more seats",
      href: "/set-subscription",
      kind: "warning",
      at,
    },
  ],
} satisfies Partial<FrameProps>;

/** What Arjun Menon, Super Admin of Demo Exports, has in the prototype's menu. */
const facts: Omit<MenuFacts, "module"> = {
  modules: demo.modules,
  has: { monitoring: true, work: true },
  rights: [
    ...["alerts.view", "devices.manage", "live.start", "screenshots.view", "recordings.view", "screen_text.view"],
    ...["monitoring.view", "profiles.view", "capture.view", "rules.view", "work.view", "clients.view", "budgets.view"],
    ...["reports.view", "company.view", "company.manage", "subscription.view", "subscription.manage", "masters.view"],
    ...["masters.manage", "roles.view", "retention.view", "audit.view"],
  ],
  alerts: { new: 15, mine: 0 },
  devicesToSettle: 2,
  schedules: 3,
  stepsLeft: 1,
  work: { my_open_tasks: 0, projects: 9, sheets: 12, flags: 6, untagged: true, reports: true },
};

const locations = {
  word: "Location",
  all: "All locations",
  options: [
    { id: "ho", name: "Head Office", shortName: "HO", timeZone: "Asia/Kolkata" },
    { id: "port", name: "Port Office", shortName: "Port", timeZone: "Asia/Kolkata" },
    { id: "wh", name: "Warehouse", shortName: "WH", timeZone: "Asia/Kolkata" },
    { id: "mum", name: "Mumbai Branch", shortName: "MUM", timeZone: "Asia/Kolkata" },
    // Not in the prototype: it proves the clock follows the location.
    { id: "dubai", name: "Dubai Office", shortName: "Dubai", timeZone: "Asia/Dubai" },
  ],
};

export async function DemoFrame(
  props: Pick<FrameProps, "module" | "place" | "privateTimes" | "logsTime"> & {
    menu: "mon" | "work" | "settings";
    timer?: TimerNow;
    children: ReactNode;
  },
) {
  const device = await cookies();
  const chosen = device.get("location")?.value ?? "";
  const closed = (device.get("closed-banners")?.value ?? "").split(",");
  return (
    <TimerContext value={props.timer}>
      <Frame
        {...demo}
        announcements={{ ...demo.announcements, closed }}
        locations={{ ...locations, chosen }}
        module={props.module}
        privateTimes={props.privateTimes}
        logsTime={props.logsTime}
        menu={appMenu(props.menu, { ...facts, module: props.module }, productWords)}
        place={props.place}
        signOut={signOut}
      >
        {props.children}
      </Frame>
    </TimerContext>
  );
}
