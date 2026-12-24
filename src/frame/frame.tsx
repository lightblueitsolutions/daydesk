"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/ui/icon";
import { Logo } from "@/ui/logo";
import { useSignOut } from "./actions";
import { Announcements, PrivateTimeBar, Reminders, UpdateBar } from "./bars";
import { Clock } from "./clock";
import { Menu } from "./menu";
import { ThemeButton } from "./theme";
import { LocationChoice, TopBar } from "./top-bar";
import type { FrameProps } from "./types";

/** The rail, sidebar and top bar around every screen (03-screens.md section 3). */
export function Frame({ children, ...props }: FrameProps & { children: ReactNode }) {
  const [side, menuOpen, setMenuOpen] = usePhoneMenu();
  const [leaving, leave] = useSignOut(props.signOut);
  const { locations } = props;
  const zone = locations?.options.find((option) => option.id === locations.chosen)?.timeZone ?? props.timeZone;
  return (
    <div className="shell">
      <a className="btn pri skip" href="#main">
        Skip to the page
      </a>
      <div
        className="side"
        id="menu"
        ref={side}
        onClick={(event) => (event.target as Element).closest("a") && setMenuOpen(false)}
      >
        {/* words-ok: the parts of DayDesk, not of a company */}
        <nav className="rail" aria-label="Areas">
          <Link className="brand" href={props.home} aria-label="DayDesk home">
            <Logo />
          </Link>
          {props.modules.map((module) => (
            <Link
              key={module.key}
              href={module.href}
              className={module.key === props.module ? "on" : undefined}
              aria-current={module.key === props.module ? "true" : undefined}
              title={module.label}
            >
              <Icon name={module.icon} size={19} />
              <small>{module.label}</small>
            </Link>
          ))}
          <span className="end" />
          <ThemeButton />
          <button type="button" title="Sign out" aria-label="Sign out" disabled={leaving} onClick={leave}>
            <Icon name="sign-out" size={19} />
          </button>
        </nav>
        <aside className="tree" aria-label={`${props.menu.title} pages`}>
          <div className="menu-tools">
            {locations && <LocationChoice locations={locations} className="" />}
            <Clock timeZone={zone} />
          </div>
          <Menu menu={props.menu} current={props.place.link} />
        </aside>
      </div>
      <div className="mainc" inert={menuOpen}>
        <TopBar {...props} zone={zone} menuOpen={menuOpen} onMenu={() => setMenuOpen(true)} />
        <PrivateTimeBar times={props.privateTimes ?? []} timeZone={props.timeZone} logsTime={props.logsTime} />
        <UpdateBar />
        {props.reminders && <Reminders reminders={props.reminders} />}
        {props.announcements && <Announcements {...props.announcements} />}
        <main className="content" id="main" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}

/** Under 900 px the menu slides in over the page and holds the keyboard. Escape or a tap outside closes it. */
function usePhoneMenu() {
  const [open, setOpen] = useState(false);
  const side = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement;
    const wide = matchMedia("(min-width: 901px)");
    const shut = () => setOpen(false);
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && shut();
    const onTap = (event: MouseEvent) => !(event.target as Element).closest(".side") && shut();
    document.body.classList.add("navopen");
    side.current?.querySelector<HTMLElement>("a")?.focus();
    document.addEventListener("keydown", onKey);
    document.addEventListener("click", onTap);
    wide.addEventListener("change", shut);
    return () => {
      document.body.classList.remove("navopen");
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("click", onTap);
      wide.removeEventListener("change", shut);
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, [open]);
  return [side, open, setOpen] as const;
}
