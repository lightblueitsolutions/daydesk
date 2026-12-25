import { count } from "@/lib/formats";

export const retentionPage = "/set-retention";

/** How long each kind of data is kept, in months, as chosen by the company. */
export type Kept = Record<Kind, number>;
export type Kind = "screenshot" | "recording" | "activity" | "page" | "clipboard" | "log";
/** How much is older than a period: whole months, or days when it is less than one month. */
export type Effect = { months: number; days: number };

const years = [12, 24, 36, 48, 60];
type About = {
  kind: Kind;
  label: string;
  choices: number[];
  /** In "This will delete 14 months of … tonight." */ short: string;
};
/** In the order of the documents (01-prd.md section 9). The database holds the same periods. */
export const kinds: About[] = [
  { kind: "screenshot", label: "Screenshots and their screen text (OCR)", choices: years, short: "screenshots" },
  { kind: "recording", label: "Recordings", choices: [6, 12], short: "recordings" },
  {
    kind: "activity",
    label: "Activity: time, apps, websites, typing and mouse counts",
    choices: years,
    short: "activity",
  },
  { kind: "page", label: "Printed-page images and scans", choices: years, short: "printed-page images" },
  { kind: "clipboard", label: "Clipboard log (if switched on)", choices: years, short: "the clipboard log" },
  {
    kind: "log",
    label: "USB, network history, failed sign-ins, location snapshots, print and scan logs", // words-ok: where a device is
    choices: years,
    short: "USB, network, sign-in, location, print and scan logs", // words-ok: where a device is
  },
];

/** "6 months", "1 year", "3 years". */
export const periodWords = (months: number) => (months % 12 ? count(months, "month") : count(months / 12, "year"));
/** "1 year–5 years". */
export const rangeWords = (choices: number[]) => `${periodWords(choices[0]!)}–${periodWords(choices.at(-1)!)}`;

/** What a shorter period does. It can't be undone after the night. */
export function lossWords({ short }: About, months: number, effect: Effect) {
  if (!effect.months && !effect.days)
    return `Nothing is old enough to be deleted tonight. From now on, ${short} older than ${periodWords(months)} will be deleted every night.`;
  const much = effect.months ? count(effect.months, "month") : count(effect.days, "day");
  return `This will delete ${much} of ${short} tonight.`;
}
