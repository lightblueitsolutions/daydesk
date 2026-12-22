"use client";

import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { pcNumber } from "@/modules/pcs/pc";
import { appPages, forgetArrival } from "@/modules/sign-in/addresses";
import { showToast } from "@/ui/toast";
import { Frame } from "./frame";
import type { FrameProps, Menu } from "./types";

type Place = { trail: string[]; title: string; menu: "me" | "mon" | "settings"; link?: string };

const places: Record<(typeof appPages)[number], Place> = {
  "/me-profile": { trail: [], title: "My profile", menu: "me" },
  "/mon-pcs": { trail: [], title: "All PCs", menu: "mon" },
  "/set-subscription": { trail: ["Settings", "Master Settings"], title: "Subscription", menu: "settings" },
  "/set-support": { trail: ["Settings", "Rule Settings", "General"], title: "Support Access", menu: "settings" },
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
  return notFound;
}

type MenuFacts = Pick<FrameProps, "home" | "company" | "modules" | "module" | "settings"> & {
  username: string;
  userNumber: string;
  /** The Super Admin's: what DayDesk costs, and what its support may see. */
  subscription: boolean;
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
  settings: ({ home, company, modules, module, settings, subscription }) => ({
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
      ...(subscription
        ? [
            {
              label: "Master Settings",
              links: [{ href: "/set-subscription", label: "Subscription", icon: "receipt" as const }],
            },
          ]
        : []),
      // Someone who only takes over Super Admin sees none of the settings yet.
      ...(settings
        ? [
            {
              label: "Rule Settings · General",
              links: [
                { href: "/set-security", label: "Security and Sign-in", icon: "key" as const },
                ...(subscription ? [{ href: "/set-support", label: "Support Access", icon: "shield" as const }] : []),
              ],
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
      { label: "PCs", links: [{ href: "/mon-pcs", label: "All PCs", icon: "screen", count: pcsToSettle }] },
      { label: "Account", links: [{ href: "/me-profile", label: "My profile", icon: "user" }] },
    ],
  }),
};

/** The frame around the page that is open. It stays in place while the person moves between pages. */
export function AppFrame({
  username,
  userNumber,
  subscription,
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
  const asked = placeOf(usePathname());
  // The page then says that it doesn't exist, and the menu around it mustn't say otherwise.
  const place = asked.menu === "mon" && !pcsToSettle ? notFound : asked;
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
      menu={menus[place.menu]({ username, userNumber, subscription, pcsToSettle, ...frame })}
    >
      {children}
    </Frame>
  );
}
