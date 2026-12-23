import { day as dayWords } from "@/lib/formats";

export const exportPage = "/set-export";
/** Where one part of an export opens. It works for a locked company too, for which every page of the app is closed. */
export const partAddress = (id: string, part: number) => `/save-export/${id}/${part}`;

/**
 * How large one zip file gets at most. It has to be made and saved within one tick of the scheduler, and a zip file that
 * every computer opens holds 4 GB and 65,535 files at most.
 */
export const mostBytes = 3_500_000_000;
export const mostFiles = 60_000;

/** What the page about the export knows. */
export type ExportPage = {
  short_name: string;
  time_zone: string;
  today: string;
  running: { started_at: string; failing: boolean; parts: number } | null;
  ready: { id: string; made_on: string; ends_at: string; parts: { part: number; bytes: number }[] } | null;
};

export const bytesWords = (bytes: number) => {
  if (bytes < 1e6) return "Less than 1 MB";
  if (bytes < 1e9) return `${Math.ceil(bytes / 1e6)} MB`;
  const gigabytes = bytes / 1e9;
  return `${gigabytes < 10 ? Number(gigabytes.toFixed(1)) : Math.round(gigabytes)} GB`;
};

/** About how large an export will be: "182 GB · 52 parts". */
export function sizeWords(bytes: number | null) {
  if (bytes === null) return "Too large to work out here";
  const parts = Math.max(1, Math.ceil(bytes / mostBytes));
  return `${bytesWords(bytes)} · ${parts} ${parts === 1 ? "part" : "parts"}`;
}

/** "DemoExports-export-22Dec2026-part1.zip". The day is "2026-12-22". */
export const partName = (company: string, day: string, part: number) =>
  `${company.replace(/[^\p{L}\p{M}\p{N}]/gu, "") || "DayDesk"}-export-${dayWords(day).replaceAll(" ", "")}-part${part}.zip`;

const MOST_LETTERS = 120;

/** A name that somebody typed, as every computer can save it. It can't lead out of its folder. */
export function cleanName(name: string) {
  const clean = name.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, "_").replace(/[. ]+$/, "");
  if (!clean) return "file";
  const letters = [...clean];
  if (letters.length <= MOST_LETTERS) return clean;
  const kind = /\.[^. ]{1,10}$/.exec(clean)?.[0] ?? "";
  return letters.slice(0, MOST_LETTERS - kind.length).join("") + kind;
}

/** "invoice (2).pdf": the same name once more. */
export const numbered = (name: string, number: number) => name.replace(/(\.[^./ ]{1,10})?$/, ` (${number})$1`);
