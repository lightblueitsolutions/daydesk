"use client";

import Link from "next/link";
import { Suspense, use, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { Icon } from "@/ui/icon";
import { StatusMark } from "@/ui/marks";
import type { Menu as MenuContents, MenuLink, MenuRecord } from "./types";

export function Menu({ menu, current }: { menu: MenuContents; current?: string }) {
  const isHere = (link: { href: string }) => link.href === current;
  return (
    <>
      <div className="tree-head">
        <b>{menu.title}</b>
        <small>{menu.note}</small>
      </div>
      {menu.sections.map((section) => {
        const key = `${menu.key}:${section.label}`;
        if ("links" in section) {
          return (
            <Group
              key={key}
              name={key}
              holdsPage={section.links.some(isHere)}
              open={!section.closed}
              heading={section.label}
            >
              <nav aria-label={section.label}>
                {section.links.map((link) => (
                  <MenuItem key={link.href} link={link} here={isHere(link)} />
                ))}
              </nav>
            </Group>
          );
        }
        const holdsPage = section.groups.some((group) => group.records.some(isHere));
        return (
          <Group key={key} name={key} holdsPage={holdsPage} open={!section.closed} heading={section.label}>
            <nav className="sub" aria-label={section.label}>
              {section.groups.map((group) => (
                <Group
                  key={group.label}
                  name={`${key}:${group.label}`}
                  holdsPage={group.records.some(isHere)}
                  open={false}
                  heading={
                    <>
                      <span>{group.label}</span>
                      <span className="n">{group.total}</span>
                    </>
                  }
                >
                  {group.records.map((record) => (
                    <MenuItem key={record.href} link={record} here={isHere(record)} />
                  ))}
                </Group>
              ))}
            </nav>
          </Group>
        );
      })}
    </>
  );
}

function MenuItem({ link, here }: { link: MenuLink | MenuRecord; here: boolean }) {
  return (
    <Link href={link.href} className={here ? "on" : undefined} aria-current={here ? "page" : undefined}>
      {"mark" in link ? <StatusMark kind={link.mark} /> : <Icon name={link.icon} size={14} />}
      <span>{link.label}</span>
      {"count" in link && link.count !== undefined && (
        <Suspense>
          <Count of={link.count} />
        </Suspense>
      )}
    </Link>
  );
}

/** A number that is still on its way holds nothing else up. */
function Count({ of }: { of: number | Promise<number> }) {
  const number = typeof of === "number" ? of : use(of);
  return number > 0 && <span className="count">{number}</span>;
}

type GroupProps = { name: string; open: boolean; holdsPage: boolean; heading: ReactNode; children: ReactNode };

/** Opens when the person's page is inside it. Otherwise it stays as they left it. */
function Group(props: GroupProps) {
  return <OpenGroup key={String(props.holdsPage)} {...props} />;
}

function OpenGroup({ name, open, holdsPage, heading, children }: GroupProps) {
  const remembered = useSyncExternalStore(
    subscribeToNothing,
    () => recallGroups()[name],
    () => undefined,
  );
  const [clicked, setClicked] = useState<boolean>();
  const isOpen = clicked ?? (holdsPage || (remembered ?? open));
  const toggle = (event: MouseEvent) => {
    event.preventDefault();
    setClicked(!isOpen);
    rememberGroup(name, !isOpen);
  };
  return (
    <details open={isOpen}>
      <summary onClick={toggle}>
        <Icon name="chevron-right" size={12} />
        {heading}
      </summary>
      {children}
    </details>
  );
}

const storeName = "menu-groups";
const subscribeToNothing = () => () => {};

function recallGroups(): Record<string, boolean | undefined> {
  try {
    return JSON.parse(localStorage.getItem(storeName) ?? "{}");
  } catch {
    return {}; // Private browsing can refuse storage. Groups then open as they do for a new person.
  }
}

function rememberGroup(name: string, open: boolean) {
  try {
    localStorage.setItem(storeName, JSON.stringify({ ...recallGroups(), [name]: open }));
  } catch {
    // As above.
  }
}
