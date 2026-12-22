"use client";

import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { appPages, forgetArrival } from "@/modules/sign-in/addresses";
import { showToast } from "@/ui/toast";
import { Frame } from "./frame";
import type { FrameProps, Menu } from "./types";

type Place = { trail: string[]; title: string; menu: "me" | "settings" };

const places: Record<(typeof appPages)[number], Place> = {
  "/me-profile": { trail: [], title: "My profile", menu: "me" },
  "/set-security": { trail: ["Settings", "Rule Settings", "General"], title: "Security and Sign-in", menu: "settings" },
  "/set-handover": {
    trail: ["Settings", "Master Settings", "Organisation Profile"],
    title: "Hand over Super Admin",
    menu: "settings",
  },
};

const menus: Record<
  Place["menu"],
  (
    person: { username: string; userNumber: string } & Pick<
      FrameProps,
      "home" | "company" | "modules" | "module" | "settings"
    >,
  ) => Menu
> = {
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
};

/** The frame around the page that is open. It stays in place while the person moves between pages. */
export function AppFrame({
  username,
  userNumber,
  arrived,
  children,
  ...frame
}: Omit<FrameProps, "menu" | "place"> & {
  username: string;
  userNumber: string;
  /** What to say once, right after the sign-in. */
  arrived?: string;
  children: ReactNode;
}) {
  const link = usePathname() as keyof typeof places;
  const place = places[link] ?? { trail: [], title: "", menu: "me" };
  useEffect(() => {
    if (!arrived) return;
    showToast(arrived);
    forgetArrival();
  }, [arrived]);
  return (
    <Frame
      {...frame}
      reminders={frame.reminders?.filter((reminder) => reminder.href !== link)}
      place={{ ...place, link }}
      menu={menus[place.menu]({ username, userNumber, ...frame })}
    >
      {children}
    </Frame>
  );
}
