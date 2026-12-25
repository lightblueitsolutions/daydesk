"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { rememberOnDevice } from "@/lib/device-memory";
import { useSignOut } from "./actions";
import { Announcements, PrivateTimeBar, Reminders, UpdateBar } from "./bars";
import { Clock } from "./clock";
import { Menu, menuOpenMark } from "./menu";
import { LocationChoice, TopBar } from "./top-bar";
import type { FrameProps } from "./types";

/** The menu and top bar around every screen (03-screens.md section 3). */
export function Frame({ children, ...props }: FrameProps & { children: ReactNode }) {
  const [side, menuOpen, setMenuOpen] = usePhoneMenu();
  const [leaving, leave] = useSignOut(props.signOut);
  const [iconsOnly, setIconsOnly] = useState(Boolean(props.iconsOnly));
  const { locations } = props;
  const zone = locations?.options.find((option) => option.id === locations.chosen)?.timeZone ?? props.timeZone;
  return (
    <div className={iconsOnly ? "shell icons" : "shell"}>
      <a className="btn pri skip" href="#main">
        Skip to the page
      </a>
      <div
        className="side"
        id="menu"
        ref={side}
        onClick={(event) => (event.target as Element).closest("a") && setMenuOpen(false)}
      >
        <Menu
          home={props.home}
          menu={props.menu}
          modules={props.modules}
          settings={props.settings}
          fullName={props.fullName}
          person={props.person}
          current={props.place.link}
          tools={
            <>
              {locations && <LocationChoice locations={locations} className="" />}
              <Clock timeZone={zone} />
            </>
          }
          iconsOnly={iconsOnly}
          onIconsOnly={(chosen) => {
            setIconsOnly(chosen);
            rememberOnDevice("left-menu", chosen ? "icons" : "names");
          }}
          leaving={leaving}
          leave={leave}
        />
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
    if (location.hash !== menuOpenMark) return;
    // Once only: a refresh or the way back shows the page.
    history.replaceState(history.state, "", location.pathname + location.search);
    if (matchMedia("(max-width: 900px)").matches) requestAnimationFrame(() => setOpen(true));
  }, []);
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement;
    const wide = matchMedia("(min-width: 901px)");
    const shut = () => setOpen(false);
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && shut();
    // Asked of the way the tap took: what was tapped may be gone from the menu by now.
    const onTap = (event: MouseEvent) => !event.composedPath().includes(side.current!) && shut();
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
