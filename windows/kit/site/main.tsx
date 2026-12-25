import { StrictMode, useSyncExternalStore, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { appMenu, type MenuFacts } from "@/frame/app-menu";
import { Frame } from "@/frame/frame";
import type { Defaults } from "@/modules/defaults/defaults";
import { CompanyDefaults } from "@/modules/defaults/page";
import type { Device } from "@/modules/devices/device";
import { DeviceList } from "@/modules/devices/list";
import { Users } from "@/modules/people/list";
import { Rules } from "@/modules/rules/list";
import { rightRows } from "@/modules/roles/rights";
import type { ListedRule } from "@/modules/rules/rules";
import { productWords } from "@/modules/words/words";
import "@/styles/index.css";
import { Toaster } from "@/ui/toast";
import { kept, listed, listen, names, read, type Kept } from "./state";

/**
 * The pages of the site that the PC tests use, with the site's own parts and made-up data, for the trial of those tests
 * on a throwaway machine. If the site changes them, the trial shows whether the tests still find their way.
 */
const step = () => localStorage.getItem("signed-in");
/** On the site too the second factor has an address of its own, and then the page that was asked for opens. */
const goOn = (next: "code" | "yes") => {
  localStorage.setItem("signed-in", next);
  history.replaceState(null, "", next === "code" ? "/two-factor" : "/mon-all-devices");
  location.reload();
};
const signOut = () => {
  localStorage.removeItem("signed-in");
  location.reload();
};

const defaults: Defaults = {
  idle_after: 1,
  discard_idle: false,
  rounding: 0,
  reporting_chain: "whole",
  private_limit: 60,
  timer_pause: true,
  timer_safety: 10,
  self_report: true,
  day_report: false,
  check_on: false,
  check_long: 15,
  check_short: 5,
};
const device = (number: string, windowsName: string, person: string): Device => ({
  id: number,
  number,
  type: "computer",
  system: "windows",
  formSet: null,
  description: null,
  windowsName,
  programVersion: "0.1.31",
  seat: "ok",
  use: "personal",
  ownership: "company",
  onlySelected: false,
  person,
  location: "Head Office",
  area: "Sales",
  lastSeenAt: new Date().toISOString(),
  clockOffsetSeconds: 0,
  accountCount: 0,
  unmatched: 0,
  doing: null,
});
const rule = ([name, is_on]: [string, boolean], place: number): ListedRule => ({
  id: name,
  number: `RL-0${place + 1}`,
  name,
  type: "web",
  trigger: { what: "example.com", minutes: 0 },
  scope: [],
  valid_mode: "always",
  valid_until: null,
  conditions: {},
  actions: { block: true },
  is_on,
  state: is_on ? "active" : "off",
  people: 4,
  last_fired_at: null,
  last_fired_for: null,
});

const pages: Record<string, (now: Kept) => ReactNode> = {
  "/mon-home": () => <h1>Overview</h1>,
  "/mon-all-devices": ({ computer }) => {
    const devices = [device("DEV-001", "DEMO-PC-01", names[1]!), device("DEV-002", computer, names[0]!)];
    return (
      <DeviceList
        show="all"
        page={1}
        list={{ all: 2, waiting: 0, found: 2, places: [{ location: "Head Office", count: 2, devices }] }}
        when={{ now: new Date().toISOString(), timeZone: "Asia/Kolkata" }}
      />
    );
  },
  "/set-users": () => (
    <Users
      users={listed()}
      seats={null}
      choices={{ places: [], teams: [], roles: [] }}
      reader={{
        mayChange: true,
        isSuperAdmin: true,
        maySwitchCheck: true,
        mayChooseProfile: true,
        maySetPassword: false,
        timeZone: "Asia/Kolkata",
      }}
    />
  ),
  "/mon-rules": ({ rules }) => (
    <Rules
      timeZone="Asia/Kolkata"
      page={{
        may_change: true,
        figures: { active: 4, not_active: 0, waiting: 0, waiting_devices: [] },
        yesterday: { fired: 0, shots: 0, clips: 0, notices: 0 },
        rules: Object.entries(rules).map(rule),
      }}
    />
  ),
  "/set-company": ({ idle }) => <CompanyDefaults defaults={{ ...defaults, idle_after: idle }} mayChange />,
};

/** What a Super Admin has, so that the menu has every word that the tests can meet there. */
const facts: MenuFacts = {
  modules: [
    { key: "mon", label: "Monitor", icon: "screen", href: "/mon-home" },
    { key: "work", label: "Work", icon: "board", href: "/work-home" },
  ],
  module: "mon",
  has: { monitoring: true, work: true },
  rights: rightRows.flatMap(({ steps }) => steps.flatMap(({ rights }) => rights)),
  alerts: { new: 3, mine: 0 },
};

function Site() {
  const now = useSyncExternalStore(listen, kept);
  if (step() !== "yes") {
    const isCode = step() === "code";
    return (
      <main>
        <h1>{isCode ? "Enter your code" : "Sign in"}</h1>
        <button type="button" onClick={() => goOn(isCode ? "yes" : "code")}>
          {isCode ? "Continue" : "Sign in"}
        </button>
        {isCode && (
          <button type="button" onClick={signOut}>
            Sign out
          </button>
        )}
      </main>
    );
  }
  return (
    <Frame
      home="/mon-home"
      company={now.company}
      modules={facts.modules}
      module={facts.module}
      menu={appMenu(location.pathname.startsWith("/set-") ? "settings" : "mon", facts, productWords)}
      place={{ trail: ["Monitoring"], title: "Page", link: location.pathname }}
      timeZone="Asia/Kolkata"
      settings="/set-home"
      person={{ name: "Arjun Menon", shownAs: "Arjun", role: "Super Admin" }}
      signOut={async () => signOut()}
    >
      {(pages[location.pathname] ?? pages["/mon-home"]!)(now)}
    </Frame>
  );
}

await read();
createRoot(document.getElementById("page")!).render(
  <StrictMode>
    <Site />
    <Toaster />
  </StrictMode>,
);
