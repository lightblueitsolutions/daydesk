import type { IconName } from "@/ui/icon";
import type { PrivateTimes } from "@/modules/private-time/private-time";

export type MenuLink = {
  href: string;
  label: string;
  icon: IconName;
  /** How many wait for the person. */
  count?: number | Promise<number>;
  /** The number only says how many there are. Nothing waits. */
  total?: boolean;
};

/** Pages that stand together in the menu, below their name. The page with all settings stands alone, without one. */
export type MenuGroup = { label?: string; links: MenuLink[] };

/** Whose pages the menu lists. */
export type MenuArea = "mon" | "work" | "settings" | "me";

export type Menu = {
  area: MenuArea;
  groups: MenuGroup[];
  /** The person's own pages, for the button that leads to them. */
  me: MenuLink[];
};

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
  /** The company's name in full. */
  fullName: string;
  modules: { key: string; label: string; icon: IconName; href: string }[];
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
  /** This device's "left-menu" cookie says that the menu shows icons only. */
  iconsOnly?: boolean;
  signOut: () => Promise<void>;
};
