"use client";

import Link from "next/link";
import { Suspense, use, useLayoutEffect, useRef, type MouseEvent, type ReactNode, type SyntheticEvent } from "react";
import { Icon, type IconName } from "@/ui/icon";
import { Logo } from "@/ui/logo";
import { changeTheme } from "./theme";
import type { FrameProps, Menu as MenuContents, MenuLink } from "./types";

type Props = Pick<FrameProps, "home" | "modules" | "settings" | "fullName" | "person"> & {
  menu: MenuContents;
  /** The menu link of the page that is open. */
  current?: string;
  /** What stands above the pages on a phone. */
  tools: ReactNode;
  iconsOnly: boolean;
  onIconsOnly: (iconsOnly: boolean) => void;
  leaving: boolean;
  leave: () => void;
};

/** At the end of an address: the menu is open on a phone. */
export const menuOpenMark = "#menu";

/** A bar with the areas, and beside it every page of the open one (03-screens.md sections 3.1 and 3.2). */
export function Menu({ menu, home, modules, settings, current, tools, leaving, leave, ...props }: Props) {
  const { area, groups, me } = menu;
  const [title, note] = {
    mon: ["Monitor", "monitor.daydesk.in"],
    work: ["Work", "work.daydesk.in"],
    settings: ["Settings", props.fullName],
    me: ["Me", props.person.name],
  }[area];
  const list = useRef<HTMLDivElement>(null);
  // The list can be longer than the window. The page that is open stays in sight.
  useLayoutEffect(() => {
    const box = list.current!;
    const here = box.querySelector<HTMLElement>("[aria-current]");
    if (!here) return;
    const end = here.offsetTop + here.offsetHeight;
    if (here.offsetTop < box.scrollTop) box.scrollTop = here.offsetTop;
    else if (end > box.scrollTop + box.clientHeight) box.scrollTop = end - box.clientHeight;
  }, [area, current, props.iconsOnly]);
  const swap = props.iconsOnly ? "Show names" : "Show icons only";
  // With icons only, the name comes beside the icon at once, and the browser's own hint would come a second time.
  const hint = (name: string) => (props.iconsOnly ? undefined : name);
  return (
    <>
      <nav {...names} className="m-bar" aria-label="Areas" /* words-ok: the parts of DayDesk, not of a company */>
        <Link className="brand" href={home} aria-label="DayDesk home">
          <Logo />
        </Link>
        {modules.map(({ key, href, icon, label }) => (
          <Area key={key} href={href} icon={icon} label={label} open={key === area} onClick={stayOnPhone} />
        ))}
        <span className="end" />
        <hr />
        {settings && <Area href={settings} icon="settings" label="Settings" open={area === "settings"} />}
        <Area href={me[0]!.href} icon="user" label="Me" open={area === "me"} onClick={stayOnPhone}>
          <Tally of={me.map(({ count }) => count)} />
        </Area>
        <button type="button" className="m-part" title={hint("Light or dark")} onClick={changeTheme}>
          <Icon name="moon" size={19} className="in-light" />
          <Icon name="sun" size={19} className="in-dark" />
          <span className="sr m-name">Switch light or dark</span>
        </button>
        <button type="button" className="m-part" title={hint("Sign out")} disabled={leaving} onClick={leave}>
          <Icon name="sign-out" size={19} />
          <span className="sr m-name">Sign out</span>
        </button>
      </nav>
      <aside className="m-pages" aria-label={`${title} pages`}>
        <div className="m-head" {...names}>
          <b>{title}</b>
          <small>{note}</small>
          <button type="button" title={hint(swap)} onClick={() => props.onIconsOnly(!props.iconsOnly)}>
            <Icon name="panel" size={16} />
            <span className="sr m-name">{swap}</span>
          </button>
        </div>
        <div className="menu-tools">{tools}</div>
        <nav className="m-list" aria-label={title} key={area} ref={list} {...names}>
          {groups.map(({ label, links }) => (
            <div key={label ?? ""} role={label && "group"} aria-label={label}>
              {label && <span className="m-title">{label}</span>}
              {links.map((link) => (
                <Page key={link.href} link={link} here={link.href === current} />
              ))}
            </div>
          ))}
        </nav>
      </aside>
    </>
  );
}

/** On a phone the menu closes when a page is chosen. An area only brings its list, so the menu stays. */
function stayOnPhone(event: MouseEvent<HTMLAnchorElement>) {
  if (!matchMedia("(max-width: 900px)").matches) return;
  event.stopPropagation();
  // Monitor and Work have an address each. The page at the other one is told to begin with its menu open (frame.tsx).
  const link = event.currentTarget;
  if (link.origin !== location.origin) link.hash = menuOpenMark;
}

/** With icons only, the name of a link hangs beside it (menu.css). This says at which height, also while the list moves. */
function placeNames({ currentTarget: list }: SyntheticEvent<HTMLElement>) {
  for (const link of list.querySelectorAll<HTMLElement>(":is(a, button):is(:hover, :focus-visible)")) {
    const { top, height } = link.getBoundingClientRect();
    link.style.setProperty("--middle", `${top + height / 2}px`);
  }
}
const names = { onMouseOver: placeNames, onFocus: placeNames, onScroll: placeNames };

function Area(props: {
  href: string;
  icon: IconName;
  label: string;
  open: boolean;
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
  children?: ReactNode;
}) {
  return (
    <Link
      href={props.href}
      className={props.open ? "m-part on" : "m-part"}
      aria-current={props.open ? "true" : undefined}
      onClick={props.onClick}
    >
      <Icon name={props.icon} size={19} />
      <span className="m-name">{props.label}</span>
      {props.children}
    </Link>
  );
}

const Page = ({ link, here }: { link: MenuLink; here: boolean }) => (
  <Link href={link.href} className={here ? "m-page on" : "m-page"} aria-current={here ? "page" : undefined}>
    <Icon name={link.icon} size={14} />
    <span className="m-name">{link.label}</span>
    <Tally of={[link.count]} total={link.total} />
  </Link>
);

type Counts = { of: MenuLink["count"][]; total?: boolean };

/** Numbers that are still on their way hold nothing else up. */
const Tally = ({ of, total }: Counts) => (
  <Suspense>
    <Sum of={of} total={total} />
  </Suspense>
);

function Sum({ of, total }: Counts) {
  let sum = 0;
  for (const count of of) sum += typeof count === "object" ? use(count) : (count ?? 0);
  return sum > 0 && <span className={total ? "m-count total" : "m-count"}>{sum}</span>;
}
