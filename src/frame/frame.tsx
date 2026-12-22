"use client";

import Link from "next/link";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { Icon } from "@/ui/icon";
import { Logo } from "@/ui/logo";
import { Announcements, UpdateBar } from "./bars";
import { Clock } from "./clock";
import { Menu } from "./menu";
import { ThemeButton } from "./theme";
import { LocationChoice, TopBar } from "./top-bar";
import type { FrameProps } from "./types";

/** The rail, sidebar and top bar around every screen (03-screens.md section 3). */
export function Frame({ children, ...props }: FrameProps & { children: ReactNode }) {
  const phoneMenu = usePhoneMenu();
  const [leaving, startLeaving] = useTransition();
  const { locations } = props;
  const zone = locations?.options.find((option) => option.id === locations.chosen)?.timeZone ?? props.timeZone;
  return (
    <div className="shell">
      <div className="side" onClick={(event) => (event.target as Element).closest("a") && phoneMenu.close()}>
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
          <button
            type="button"
            title="Sign out"
            aria-label="Sign out"
            disabled={leaving}
            onClick={() => startLeaving(props.signOut)}
          >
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
      <div className="mainc">
        <TopBar {...props} zone={zone} onMenu={phoneMenu.toggle} />
        <UpdateBar />
        <Announcements messages={props.announcements ?? []} />
        <main className="content" id="main">
          {children}
        </main>
      </div>
    </div>
  );
}

/** Under 900 px the menu slides in over the page. Escape or a tap outside closes it. */
function usePhoneMenu() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    document.body.classList.add("navopen");
    const close = (event: Event) => {
      const outside =
        event instanceof KeyboardEvent ? event.key === "Escape" : !(event.target as Element).closest(".side");
      if (outside) setOpen(false);
    };
    document.addEventListener("keydown", close);
    document.addEventListener("click", close);
    return () => {
      document.body.classList.remove("navopen");
      document.removeEventListener("keydown", close);
      document.removeEventListener("click", close);
    };
  }, [open]);
  return { close: () => setOpen(false), toggle: () => setOpen((now) => !now) };
}
