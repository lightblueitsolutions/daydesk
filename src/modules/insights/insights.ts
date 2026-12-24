import { shortMomentOf } from "@/lib/dates";
import { duration } from "@/lib/formats";
import { unlikeWords, type AlertFacts } from "@/modules/alerts/alerts";
import type { Mark } from "@/ui/marks";

// Anomalies and risk (S07): patterns for a person to look at. Nothing here changes anyone's hours or pay.

export const insightsPage = "/mon-insights";
export const scoresOnAPage = 50;

export type FlagKind = "steady_input" | "other_user" | "productivity" | "off_hours" | "new_app";
export type Flag = {
  id: string;
  kind: FlagKind;
  day: string;
  /** On how many of the last 7 days it was so. The flag is about the newest. */
  days: number;
  at: string;
  who: string;
  /** Their User ID, for the address of their day. */
  number: string;
  device: string | null;
  /** The app that can be allowed, or that is unusual. */
  app: string | null;
  zone: string;
  detail: NonNullable<AlertFacts["detail"]>;
};
export type Panel = "other_user" | "steady_input" | "other";
export type Score = { number: string; name: string; title: string | null; score: number; reasons: FlagKind[] };
export type AllowedApp = { id: string; name: string };
export type Insights = {
  /** Of the last 7 days, the newest first, and the newest 20 of each panel. */
  flags: Flag[];
  /** How many there are in each panel. */
  totals: Record<Panel, number>;
  people: Score[];
  /** How many people there are on all pages. */
  found: number;
  allowed: AllowedApp[];
  may_allow: boolean;
};

const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const texts: Record<FlagKind, (flag: Flag, today: string) => string> = {
  other_user: ({ detail, zone }) => `${unlikeWords(detail, zone)} (last 30 days)`,
  steady_input: ({ detail: { gap, minutes, input, app, tool } }) =>
    gap === undefined
      ? `${app} was used for ${duration(Number(minutes))}. Such a program can move the mouse by itself.`
      : `${input === "clicks" ? "Clicks" : "Mouse moves"} every ${Number(gap).toFixed(1)} s for ${duration(Number(minutes))}` +
        `${app ? `, with ${app} in front` : ""}. Possible jiggler${tool ? `: ${tool}` : ""}.`,
  productivity: ({ detail: { points } }) => `Productivity down ${points} points vs the 4-week average`,
  off_hours: ({ at, zone }, today) => {
    const here = new Date(new Date(at).toLocaleDateString("en-CA", { timeZone: zone }));
    return `Off-hours work: ${shortMomentOf(at, zone, new Date(today))} (${weekdays[here.getUTCDay()]})`;
  },
  new_app: ({ app, detail }) => `Unusual app: ${app ?? detail.app} (first time)`,
};
export const flagText = (flag: Flag, today: string) =>
  texts[flag.kind](flag, today) + (flag.days > 1 ? ` · ${flag.days} of the last 7 days` : "");
export const flagTitle = ({ who, device }: Flag) => [who, device].filter(Boolean).join(" · ");

/** Over 60 is worth a review, over 40 is worth watching. */
export const riskOf = (score: number): [Mark, string] =>
  score > 60 ? ["danger", "Review"] : score > 40 ? ["warning", "Watch"] : ["success", "Fine"];

const reasons: Record<FlagKind, string> = {
  steady_input: "suspicious input",
  other_user: "possible other user",
  productivity: "productivity drop",
  off_hours: "off-hours work",
  new_app: "unusual app",
};
export const reasonWords = (kinds: FlagKind[]) => {
  const words = kinds.map((kind) => reasons[kind]).join(", ");
  return words && words[0]!.toUpperCase() + words.slice(1);
};
