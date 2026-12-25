import type { IconName } from "@/ui/icon";
import type { PrivateTimes } from "@/modules/private-time/private-time";

export type MenuLink = {
  href: string;
  label: string;
  /** One line that says what the page is for. */
  about: string;
  icon: IconName;
  /** How many wait for the person. */
  count?: number | Promise<number>;
  /** The number only says how many there are. Nothing waits. */
  total?: boolean;
};

/** A button of the bar, and the pages that it shows. It has one page at least. */
export type MenuGroup = { key: string; label: string; icon: IconName; about?: string; links: MenuLink[] };

export type Menu = {
  title: string;
  groups: MenuGroup[];
  /** The person's own pages. */
  me: MenuGroup;
  /** They stand at the top of the bar, for someone who mostly comes for them. */
  meFirst: boolean;
  /** Given inside Settings: the way back to the module, and the page with all settings. */
  settings?: { back?: FrameProps["modules"][number]; all: MenuLink };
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
