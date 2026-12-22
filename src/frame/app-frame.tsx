"use client";

import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { appPages, forgetArrival } from "@/modules/sign-in/addresses";
import { showToast } from "@/ui/toast";
import { Frame } from "./frame";
import type { FrameProps, Menu } from "./types";

type Place = { trail: string[]; title: string; menu: "me" };

const places: Record<(typeof appPages)[number], Place> = {
  "/me-profile": { trail: [], title: "My profile", menu: "me" },
};

const menus: Record<Place["menu"], (person: { username: string; userNumber: string }) => Menu> = {
  me: ({ username, userNumber }) => ({
    key: "me",
    title: "Me",
    note: `${username} · ${userNumber}`,
    sections: [{ label: "Me", links: [{ href: "/me-profile", label: "My profile", icon: "user" }] }],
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
    <Frame {...frame} place={{ ...place, link }} menu={menus[place.menu]({ username, userNumber })}>
      {children}
    </Frame>
  );
}
