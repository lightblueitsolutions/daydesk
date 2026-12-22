"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { pcNumber } from "@/modules/pcs/pc";
import { appPages, forgetArrival } from "@/modules/sign-in/addresses";
import { showToast } from "@/ui/toast";
import { Frame } from "./frame";
import { RecordNameContext } from "./record-name";
import type { FrameProps, Menu } from "./types";

type Place = { trail: string[]; title: string; menu: "me" | "mon" | "settings"; link?: string };

const places: Record<(typeof appPages)[number], Place> = {
  "/me-profile": { trail: [], title: "My profile", menu: "me" },
  "/mon-pcs": { trail: [], title: "All PCs", menu: "mon" },
  "/mon-people": { trail: [], title: "People", menu: "mon" },
  "/set-security": { trail: ["Settings", "Rule Settings", "General"], title: "Security and Sign-in", menu: "settings" },
  "/set-handover": {
    trail: ["Settings", "Master Settings", "Organisation Profile"],
    title: "Hand over Super Admin",
    menu: "settings",
  },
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

type MenuFacts = Pick<FrameProps, "home" | "company" | "modules" | "module" | "settings"> & {
  username: string;
  userNumber: string;
  monitors: boolean;
  /** Given to people who may open the PCs. */
  pcsToSettle?: Promise<number>;
};

const menus: Record<Place["menu"], (facts: MenuFacts) => Menu> = {
  me: ({ username, userNumber }) => ({
    key: "me",
    title: "Me",
    note: `${username} · ${userNumber}`,
    sections: [{ label: "Me", links: [{ href: "/me-profile", label: "My profile", icon: "user" }] }],
  }),
  settings: ({ home, company, modules, module, settings }) => ({
    key: "settings",
    title: "Settings",
    note: company,
    sections: [
      {
        label: "Settings",
        links: [
          {
            href: home,
            label: `Back to ${modules.find((one) => one.key === module)?.label ?? "DayDesk"}`,
            icon: "chevron-left",
          },
        ],
      },
      // Someone who only takes over Super Admin sees none of the settings yet.
      ...(settings
        ? [
            {
              label: "Rule Settings · General",
              links: [{ href: "/set-security", label: "Security and Sign-in", icon: "key" as const }],
            },
          ]
        : []),
    ],
  }),
  mon: ({ pcsToSettle }) => ({
    key: "mon",
    title: "Monitoring",
    note: "monitor.daydesk.in",
    sections: [
      { label: "People", links: [{ href: "/mon-people", label: "People", icon: "users" }] },
      ...(pcsToSettle
        ? [
            {
              label: "PCs",
              links: [{ href: "/mon-pcs", label: "All PCs", icon: "screen" as const, count: pcsToSettle }],
            },
          ]
        : []),
      { label: "Account", links: [{ href: "/me-profile", label: "My profile", icon: "user" }] },
    ],
  }),
};

/** The frame around the page that is open. It stays in place while the person moves between pages. */
export function AppFrame({
  username,
  userNumber,
  monitors,
  pcsToSettle,
  arrived,
  children,
  ...frame
}: Omit<FrameProps, "menu" | "place"> &
  MenuFacts & {
    /** What to say once, right after the sign-in. */
    arrived?: string;
    children: ReactNode;
  }) {
  const path = usePathname();
  const [record, setRecord] = useState<{ path: string; name: string }>();
  const asked = placeOf(path);
  // The page then says that it doesn't exist, and the menu around it mustn't say otherwise.
  const closed = asked.menu === "mon" && !(asked.link === "/mon-pcs" ? pcsToSettle : monitors);
  const place = closed ? notFound : { ...asked, title: record?.path === path ? record.name : asked.title };
  useEffect(() => {
    if (!arrived) return;
    showToast(arrived);
    forgetArrival();
  }, [arrived]);
  return (
    <Frame
      {...frame}
      reminders={frame.reminders?.filter((reminder) => reminder.href !== place.link)}
      place={place}
      menu={menus[place.menu]({ username, userNumber, monitors, pcsToSettle, ...frame })}
    >
      <RecordNameContext value={setRecord}>{children}</RecordNameContext>
    </Frame>
  );
}
