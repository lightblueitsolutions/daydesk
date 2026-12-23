import type { Notice } from "@/frame/types";
import type { BellNotice } from "./bell";

/**
 * Task alerts as messages of the browser. They are for this browser only, because that is where the person allows them,
 * and they come while DayDesk is open in it, also behind other windows.
 */
const onKey = "daydesk-browser-alerts";
const toldKey = "daydesk-told-until";

export type AlertChoice = "on" | "off" | "blocked" | "missing";

/** What this browser does now. */
export function alertChoice(): AlertChoice {
  if (typeof Notification === "undefined") return "missing";
  if (Notification.permission === "denied") return "blocked";
  return Notification.permission === "granted" && localStorage.getItem(onKey) === "on" ? "on" : "off";
}

/** Asks the browser for its permission when needed. */
export async function switchAlerts(on: boolean): Promise<AlertChoice> {
  if (on && typeof Notification !== "undefined" && (await Notification.requestPermission()) === "granted") {
    localStorage.setItem(onKey, "on");
    // Only what comes from now on.
    localStorage.setItem(toldKey, new Date().toISOString());
  } else localStorage.removeItem(onKey);
  return alertChoice();
}

/** What came since the last message and hasn't been looked at, the oldest first. */
export const untold = (notices: BellNotice[], toldUntil: string) =>
  notices.filter((notice) => !notice.seen && Date.parse(notice.at) > Date.parse(toldUntil)).reverse();

/** Shows a message for each new notification, once, however many pages are open. */
export function tellInBrowser(notices: BellNotice[], inWords: (notice: BellNotice) => Notice | undefined) {
  if (alertChoice() !== "on") return;
  const news = untold(notices, localStorage.getItem(toldKey) ?? new Date().toISOString());
  if (!news.length) return;
  localStorage.setItem(toldKey, news.at(-1)!.at);
  for (const notice of news) {
    const said = inWords(notice);
    if (!said) continue;
    try {
      const message = new Notification(said.title, { body: said.detail, tag: notice.id, icon: "/icon.svg" });
      message.onclick = () => {
        window.focus();
        location.assign(said.href);
      };
    } catch {
      // Chrome on Android shows them only for an installed app. The bell has them all the same.
    }
  }
}
