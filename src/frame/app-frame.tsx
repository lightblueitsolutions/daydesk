"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { pcNumber } from "@/modules/pcs/pc";
import { settingsFor, settingsHome } from "@/modules/settings/pages";
import { appPages, forgetArrival } from "@/modules/sign-in/addresses";
import { showToast } from "@/ui/toast";
import { Frame } from "./frame";
import { RecordNameContext } from "./record-name";
import type { FrameProps, Menu } from "./types";

type Place = { trail: string[]; title: string; menu: "me" | "mon" | "settings"; link?: string };

const master = (title: string): Place => ({ trail: ["Settings", "Master Settings"], title, menu: "settings" });

const places: Record<(typeof appPages)[number], Place> = {
  "/me-profile": { trail: [], title: "My profile", menu: "me" },
  "/mon-pcs": { trail: [], title: "All PCs", menu: "mon" },
  "/mon-people": { trail: [], title: "People", menu: "mon" },
  "/mon-input": { trail: [], title: "Typing and mouse", menu: "mon" },
  "/mon-recordings": { trail: [], title: "Recordings", menu: "mon" },
  "/mon-shots": { trail: [], title: "Screenshots", menu: "mon" },
  "/set-home": { trail: [], title: "Settings", menu: "settings" },
  "/set-org": master("Organisation Profile"),
  "/set-subscription": master("Subscription"),
  "/set-locations": master("Location Master"), // words-ok: menu label
  "/set-users": master("User Master"),
  "/set-roles": master("Role Master"),
  "/set-terms": master("Terminology Master"),
  "/set-teams": master("Teams"), // words-ok: menu label
  "/set-security": { trail: ["Settings", "Rule Settings", "General"], title: "Security and Sign-in", menu: "settings" },
  "/set-support": { trail: ["Settings", "Rule Settings", "General"], title: "Support Access", menu: "settings" },
  "/set-handover": {
    trail: ["Settings", "Master Settings", "Organisation Profile"],
    title: "Hand over Super Admin",
    menu: "settings",
  },
  "/set-checklist": { trail: [], title: "First-login checklist", menu: "mon" },
  "/set-audit": { trail: ["Settings", "Audit Trail"], title: "Audit Trail", menu: "settings" },
  "/mon-capture": { trail: ["Settings", "Rule Settings", "Monitoring"], title: "Capture Settings", menu: "settings" },
};

const notFound: Place = { trail: [], title: "Not found", menu: "me" };

/** Where a page is. The page of one record is named after it, and its list stays lit in the menu. */
function placeOf(path: string): Place {
  const listed = places[path as keyof typeof places];
  if (listed) return { ...listed, link: path };
  const pc = pcNumber(/^\/pc[-/](.+)$/i.exec(path)?.[1] ?? "");
  if (pc) return { trail: ["All PCs"], title: pc, menu: "mon", link: "/mon-pcs" };
  if (/^\/person[-/]\d+$/i.test(path)) return { trail: ["People"], title: "Person", menu: "mon", link: "/mon-people" };
  return notFound;
}

type MenuFacts = Pick<FrameProps, "home" | "modules" | "module"> & {
  /** The company's legal name. The top bar has the short one. */
  fullName: string;
  /** What the person's role may do. */
  rights: string[];
  username: string;
  userNumber: string;
  monitors: boolean;
  /** Given to people who may open the PCs. */
  pcsToSettle?: Promise<number>;
  /** Given to people who may set the company up. */
  stepsLeft?: Promise<number>;
};

const menus: Record<Place["menu"], (facts: MenuFacts) => Menu> = {
  me: ({ username, userNumber }) => ({
    key: "me",
    title: "Me",
    note: `${username} · ${userNumber}`,
    sections: [{ label: "Me", links: [{ href: "/me-profile", label: "My profile", icon: "user" }] }],
  }),
  settings: ({ home, fullName, modules, module, rights }) => ({
    key: "settings",
    title: "Settings",
    note: fullName,
    sections: [
      {
        label: "Settings",
        links: [
          {
            href: home,
            label: `Back to ${modules.find((one) => one.key === module)?.label ?? "DayDesk"}`,
            icon: "chevron-left",
          },
          // Someone who only takes over Super Admin sees none of the settings yet.
          ...(settingsFor(rights).length ? [{ href: settingsHome, label: "All settings", icon: "grid" as const }] : []),
        ],
      },
      ...settingsFor(rights).map(({ label, pages }) => ({ label, links: pages })),
    ],
  }),
  mon: ({ monitors, pcsToSettle, stepsLeft, rights }) => ({
    key: "mon",
    title: "Monitoring",
    note: "monitor.daydesk.in",
    sections: [
      ...(monitors
        ? [
            {
              label: "People",
              links: [
                { href: "/mon-people", label: "People", icon: "users" as const },
                { href: "/mon-input", label: "Typing and mouse", icon: "sliders" as const },
              ],
            },
            {
              label: "Screens",
              links: [
                {
                  href: "/mon-shots",
                  label: "Screenshots",
                  // The page then says which right is missing.
                  icon: rights.includes("screenshots.view") ? ("capture" as const) : ("lock" as const),
                },
                {
                  href: "/mon-recordings",
                  label: "Recordings",
                  icon: rights.includes("recordings.view") ? ("record" as const) : ("lock" as const),
                },
              ],
            },
          ]
        : []),
      ...(pcsToSettle
        ? [
            {
              label: "PCs",
              links: [{ href: "/mon-pcs", label: "All PCs", icon: "screen" as const, count: pcsToSettle }],
            },
          ]
        : []),
      {
        label: "Account",
        links: [
          { href: "/me-profile", label: "My profile", icon: "user" },
          ...(stepsLeft
            ? [{ href: "/set-checklist", label: "Set-up checklist", icon: "checkbox" as const, count: stepsLeft }]
            : []),
        ],
      },
    ],
  }),
};

/** The frame around the page that is open. It stays in place while the person moves between pages. */
export function AppFrame({
  username,
  userNumber,
  monitors,
  pcsToSettle,
  stepsLeft,
  rights,
  fullName,
  arrived,
  children,
  ...frame
}: Omit<FrameProps, "menu" | "place" | "settings"> &
  MenuFacts & {
    /** What to say once, right after the sign-in. */
    arrived?: string;
    children: ReactNode;
  }) {
  const path = usePathname();
  const [record, setRecord] = useState<{ path: string; name: string }>();
  const asked = placeOf(path);
  // The page then says that it doesn't exist, and the menu around it mustn't say otherwise.
  const { link } = asked;
  const closed =
    link === "/set-audit"
      ? !rights.includes("audit.view")
      : asked.menu === "mon" && !(link === "/mon-pcs" ? pcsToSettle : link === "/set-checklist" ? stepsLeft : monitors);
  const place = closed ? notFound : { ...asked, title: record?.path === path ? record.name : asked.title };
  useEffect(() => {
    if (!arrived) return;
    showToast(arrived);
    forgetArrival();
  }, [arrived]);
  return (
    <Frame
      {...frame}
      settings={settingsFor(rights).length ? settingsHome : undefined}
      reminders={frame.reminders?.filter((reminder) => reminder.href !== place.link)}
      place={place}
      menu={menus[place.menu]({
        username,
        userNumber,
        monitors,
        pcsToSettle,
        stepsLeft,
        rights,
        fullName,
        ...frame,
      })}
    >
      <RecordNameContext value={setRecord}>{children}</RecordNameContext>
    </Frame>
  );
}
