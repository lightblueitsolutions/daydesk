import type { IconName } from "@/ui/icon";
import type { Mark } from "@/ui/marks";
import type { PrivateTimes } from "@/modules/private-time/private-time";

export type MenuLink = { href: string; label: string; icon: IconName; count?: number | Promise<number> };

/** A place or a project: its mark says how it is doing. */
export type MenuRecord = { href: string; label: string } & ({ icon: IconName } | { mark: Mark });

export type MenuSection = { label: string; closed?: boolean } & (
  { links: MenuLink[] } | { groups: { label: string; total: number; records: MenuRecord[] }[] }
);

export type Menu = { key: string; title: string; note: string; sections: MenuSection[] };

export type Notice = {
  id: string;
  title: string;
  detail: string;
  href: string;
  kind: "accent" | "warning" | "danger";
  at: string;
};

export type FrameProps = {
  home: string;
  company: string;
  modules: { key: string; label: string; icon: IconName; href: string }[];
  /** The module the person is in, or came from. */
  module: string;
  menu: Menu;
  /** Where the person is: the words after the company name, the page's title, and its menu link. */
  place: { trail: string[]; title: string; link?: string };
  search?: { hint: string };
  timeZone: string;
  /** Given only to people who can see more than one location. */
  locations?: {
    word: string;
    all: string;
    options: { id: string; name: string; shortName: string; timeZone: string }[];
    chosen: string;
  };
  settings?: string;
  notices?: Notice[];
  /** How many of them are new. Without it, all are. */
  newNotices?: number;
  onNoticesOpen?: () => void;
  person: { name: string; shownAs: string; role: string; profile?: string };
  /** `closed` holds the ids in this device's "closed-banners" cookie, so that a closed one is never drawn. */
  announcements?: { messages: { id: string; text: string }[]; closed: string[] };
  /** What this person still has to do, with the page to do it on. */
  reminders?: { text: string; href: string; label: string }[];
  /** Where the person's own Private time is on. It stays on top of every page until it ends. */
  privateTimes?: PrivateTimes;
  /** They have a Work login, and so time to log. */
  logsTime?: boolean;
  signOut: () => Promise<void>;
};
