"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, use, useState, type MouseEvent, type ReactNode } from "react";
import { Icon, type IconName } from "@/ui/icon";
import { Logo } from "@/ui/logo";
import { ThemeChoice } from "./theme";
import type { FrameProps, MenuGroup, MenuLink } from "./types";

type Props = Pick<FrameProps, "home" | "menu" | "modules" | "module" | "settings"> & {
  /** The menu link of the page that is open. */
  current?: string;
  /** On a phone: the menu is over the page now. */
  slidIn: boolean;
  /** What stands above the pages on a phone. */
  tools: ReactNode;
  leaving: boolean;
  leave: () => void;
};

/** A bar with the groups, and beside it the pages of the open group (03-screens.md section 3.1). */
export function Menu({ menu, home, modules, module, settings, current, slidIn, tools, leaving, leave }: Props) {
  const { groups, me, meFirst } = menu;
  const path = usePathname();
  const [chosen, setChosen] = useState<{ on: string; slidIn: boolean; key: string }>();
  // The page that opens says which group is open, and so does the page a phone's menu is opened on.
  if (chosen && (chosen.on !== path || chosen.slidIn !== slidIn)) setChosen(undefined);
  const everyGroup = [...groups, me];
  const holdsPage = (group: MenuGroup) => group.links.some(({ href }) => href === current);
  // The page with all settings lists the groups themselves.
  const open =
    everyGroup.find(({ key }) => key === chosen?.key) ??
    everyGroup.find(holdsPage) ??
    (menu.settings ? undefined : everyGroup[0]!);

  /** With a mouse a group opens with its first page. On a phone the menu stays, so that the right page can be chosen. */
  const show = (group: MenuGroup) => (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    setChosen({ on: path, slidIn, key: group.key });
    if (!matchMedia("(max-width: 900px)").matches) return;
    event.preventDefault();
    event.stopPropagation();
  };
  const button = (group: MenuGroup) => (
    <BarLink
      key={group.key}
      href={firstOf(group)}
      icon={group.icon}
      label={group.label}
      open={group === open}
      here={holdsPage(group)}
      onClick={show(group)}
    >
      <Waiting links={group.links} />
    </BarLink>
  );
  const { back, all } = menu.settings ?? {};
  return (
    <>
      <nav className="m-bar" aria-label="Groups">
        <Link className="brand" href={home} aria-label="DayDesk home">
          <Logo />
        </Link>
        {back && (
          <>
            <BarLink href={back.href} icon="chevron-left" label={back.label} about={`Back to ${back.label}`} />
            <hr />
          </>
        )}
        {all && (
          <BarLink
            href={all.href}
            icon={all.icon}
            label="All"
            about={all.label}
            open={!open}
            here={current === all.href}
            onClick={() => setChosen(undefined)}
          />
        )}
        {meFirst && (
          <>
            {button(me)}
            {groups.length > 0 && <hr />}
          </>
        )}
        {groups.map(button)}
        <span className="end" />
        {((!all && settings) || !meFirst) && <hr />}
        {!all && settings && <BarLink href={settings} icon="settings" label="Settings" />}
        {!meFirst && button(me)}
      </nav>
      <aside className="m-pages" aria-label={`${menu.title} pages`}>
        <div className="menu-tools">{tools}</div>
        {!all && modules.length > 1 && (
          // words-ok: the parts of DayDesk, not of a company
          <nav className="m-modules" aria-label="Areas">
            {modules.map(({ key, href, icon, label }) => (
              <Link
                key={key}
                href={href}
                className={key === module ? "on" : undefined}
                aria-current={key === module ? "true" : undefined}
              >
                <Icon name={icon} size={15} />
                {label}
              </Link>
            ))}
          </nav>
        )}
        <b className="m-head" aria-live="polite">
          {!open ? menu.title : all && open !== me ? `${menu.title} · ${open.label}` : open.label}
        </b>
        <nav className="m-list" aria-label={open?.label ?? menu.title}>
          {open ? (
            open.links.map((link) => <Page key={link.href} link={link} here={link.href === current} />)
          ) : (
            <>
              <Page link={all!} here={all!.href === current} />
              {groups.map((group) => (
                <Page
                  key={group.key}
                  link={{ ...group, about: group.about ?? "", href: firstOf(group) }}
                  onClick={show(group)}
                />
              ))}
            </>
          )}
        </nav>
        <div className="m-foot">
          <ThemeChoice />
          <button type="button" disabled={leaving} onClick={leave}>
            <Icon name="sign-out" size={15} />
            Sign out
          </button>
        </div>
      </aside>
    </>
  );
}

/** Where a group leads: to its first page that the person's role opens. */
const firstOf = ({ links }: MenuGroup) => (links.find(({ icon }) => icon !== "lock") ?? links[0]!).href;

function BarLink(props: {
  href: string;
  icon: IconName;
  label: string;
  /** What it is called where the word alone doesn't say enough. */
  about?: string;
  open?: boolean;
  /** The page that is open is in this group. */
  here?: boolean;
  onClick?: (event: MouseEvent) => void;
  children?: ReactNode;
}) {
  return (
    <Link
      href={props.href}
      className={props.open ? "m-group on" : "m-group"}
      aria-label={props.about}
      aria-current={props.here ? "true" : undefined}
      title={props.about ?? props.label}
      onClick={props.onClick}
    >
      <Icon name={props.icon} size={19} />
      <span>{props.label}</span>
      {props.children}
    </Link>
  );
}

function Page({ link, here, onClick }: { link: MenuLink; here?: boolean; onClick?: (event: MouseEvent) => void }) {
  return (
    <Link
      href={link.href}
      className={here ? "m-page on" : "m-page"}
      aria-current={here ? "page" : undefined}
      onClick={onClick}
    >
      <Icon name={link.icon} size={16} />
      <b>{link.label}</b>
      <Tally of={[link.count]} total={link.total} />
      <small>{link.about}</small>
    </Link>
  );
}

/** What waits in a whole group. */
const Waiting = ({ links }: { links: MenuLink[] }) => (
  <Tally of={links.flatMap(({ count, total }) => (total ? [] : [count]))} />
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
