"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState } from "react";
import { rememberOnDevice } from "@/lib/device-memory";
import { Button, ButtonLink } from "@/ui/button";
import { SidePanel } from "@/ui/dialog";
import { TimerChip } from "@/modules/work/timer-parts";
import { Icon } from "@/ui/icon";
import { Avatar } from "@/ui/people";
import { useRefresh, useSignOut } from "./actions";
import { Clock } from "./clock";
import type { FrameProps, Notice } from "./types";

export function TopBar(props: FrameProps & { zone: string; menuOpen: boolean; onMenu: () => void }) {
  const [, refresh] = useRefresh();
  const { place } = props;
  return (
    <header className="topbar">
      <button
        type="button"
        className="btn ghost icon menu-btn"
        aria-label="Open menu"
        aria-expanded={props.menuOpen}
        aria-controls="menu"
        onClick={props.onMenu}
      >
        <Icon name="menu" />
      </button>
      <div className="crumb">
        <span className="env hide-sm">{props.company.toUpperCase()}</span>
        {place.trail.map((step) => (
          <Fragment key={step}>
            <span className="hide-sm">›</span>
            <span className="hide-sm">{step}</span>
          </Fragment>
        ))}
        <span className="hide-sm">›</span>
        <b>{place.title}</b>
      </div>
      <span className="sp" />
      {props.search && <Search hint={props.search.hint} />}
      {props.locations && <LocationChoice locations={props.locations} className="hide-sm" />}
      <Clock timeZone={props.zone} />
      <Button look="quiet" icon="refresh" title="Refresh" aria-label="Refresh" onClick={() => refresh("Refreshed")} />
      <TimerChip />
      {props.settings && (
        <ButtonLink look="quiet" icon="settings" title="Settings" aria-label="Settings" href={props.settings} />
      )}
      {props.notices && (
        <Bell notices={props.notices} count={props.newNotices ?? props.notices.length} onOpen={props.onNoticesOpen} />
      )}
      <Profile person={props.person} signOut={props.signOut} />
    </header>
  );
}

function Search({ hint }: { hint: string }) {
  const router = useRouter();
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const goToSearch = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      box.current?.focus();
    };
    document.addEventListener("keydown", goToSearch);
    return () => document.removeEventListener("keydown", goToSearch);
  }, []);
  return (
    <form
      className="hsearch"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        const words = box.current?.value.trim();
        if (words) router.push(`/search?${new URLSearchParams({ q: words })}`);
      }}
    >
      <Icon name="search" size={14} />
      <input ref={box} type="search" name="q" placeholder={hint} aria-label="Search" autoComplete="off" />
      <kbd aria-hidden="true">Ctrl K</kbd>
    </form>
  );
}

export function LocationChoice({
  locations,
  className,
}: {
  locations: NonNullable<FrameProps["locations"]>;
  className: string;
}) {
  const [refreshing, refresh] = useRefresh();
  const [picked, setPicked] = useState(locations.chosen);
  const choose = (id: string) => {
    const chosen = locations.options.find((option) => option.id === id);
    setPicked(id);
    refresh(chosen ? `Showing ${chosen.name} only` : `Showing ${locations.all.toLowerCase()}`, () =>
      rememberOnDevice("location", id),
    );
  };
  return (
    <label className={`locsel ${className}`} title={locations.word}>
      <span className="sr">{locations.word}</span>
      <select
        value={refreshing ? picked : locations.chosen}
        onChange={(event) => choose(event.target.value)}
        aria-label={locations.word}
      >
        <option value="">{locations.all}</option>
        {locations.options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.shortName}
          </option>
        ))}
      </select>
    </label>
  );
}

/** A file that was made in the background. */
const isFile = (href: string) => href.startsWith("/rep-file-");

function Bell({ notices, count, onOpen }: { notices: Notice[]; count: number; onOpen?: () => void }) {
  const [open, setOpen] = useState(false);
  // Opening the panel clears the count, until it changes.
  const [seen, setSeen] = useState<number>();
  if (seen !== undefined && seen !== count) setSeen(undefined);
  const waiting = seen === undefined ? count : 0;
  return (
    <>
      <button
        type="button"
        className="btn ghost icon"
        aria-label={waiting > 0 ? `Notifications, ${waiting} new` : "Notifications"}
        style={{ position: "relative" }}
        onClick={() => {
          setOpen(true);
          setSeen(count);
          onOpen?.();
        }}
      >
        <Icon name="bell" />
        {waiting > 0 && <span className="dotc">{waiting}</span>}
      </button>
      {open && (
        <SidePanel title="Notifications" onClose={() => setOpen(false)}>
          {notices.length === 0 && <div className="empty">No notifications.</div>}
          {notices.map((notice) => (
            <div className="li" key={notice.id}>
              <span className={`ic ${notice.kind}`}>
                <Icon name={notice.kind === "danger" ? "warning" : "bell"} size={14} />
              </span>
              <div className="bd">
                <b>
                  {isFile(notice.href) ? (
                    // The browser saves a file and stays on the page. A link of Next.js would fetch it first.
                    <a className="cover" href={notice.href} onClick={() => setOpen(false)}>
                      {notice.title}
                    </a>
                  ) : (
                    <Link className="cover" href={notice.href} onClick={() => setOpen(false)}>
                      {notice.title}
                    </Link>
                  )}
                </b>
                <p>{notice.detail}</p>
              </div>
              <span className="ts">{notice.at}</span>
            </div>
          ))}
        </SidePanel>
      )}
    </>
  );
}

function Profile({ person, signOut }: Pick<FrameProps, "person" | "signOut">) {
  const [open, setOpen] = useState(false);
  const [leaving, leave] = useSignOut(signOut);
  return (
    <>
      <button type="button" className="viewas" title="Profile menu" onClick={() => setOpen(true)}>
        <Avatar name={person.name} />
        <span className="hide-sm">
          <small>{person.role}</small>
          {person.shownAs}
        </span>
        <Icon name="chevron-down" size={12} />
      </button>
      {open && (
        <SidePanel title="Profile" onClose={() => setOpen(false)}>
          <div className="card">
            <div className="cb">
              <div className="row nw">
                <Avatar name={person.name} />
                <div className="sp">
                  <b>{person.shownAs}</b>
                  <div className="small muted">{person.role}</div>
                </div>
              </div>
            </div>
            <div className="cb flush">
              {person.profile && (
                <Link className="li" href={person.profile} onClick={() => setOpen(false)}>
                  <Icon name="user" />
                  <span className="sp">My profile</span>
                </Link>
              )}
              <button type="button" className="li" disabled={leaving} onClick={leave}>
                <Icon name="sign-out" />
                <span className="sp">Sign Out</span>
              </button>
            </div>
          </div>
        </SidePanel>
      )}
    </>
  );
}
