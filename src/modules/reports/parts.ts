import { daysAfter } from "@/modules/activity/day";
import type { Answer, ReportName } from "./reports";

/** Some of a report's days. */
export type Part = { from: string; to: string };
/** One page of a part, or of the whole report when there is no part. */
export type GetRows = (page: number, size: number, part?: Part) => Promise<unknown[]>;

/** Reports that go from the newest day to the oldest, or week by week. The others have a row for a person, an app or a task. */
const byDay: ReportName[] = ["worked", "recon", "private", "prints", "usb", "live"];
const byWeek: ReportName[] = ["timesheets", "targets"];

/** As many rows as the database gives within a few seconds. The hours of a timesheet take it longer. */
export const rowsAtOnce = (name: ReportName) => (name === "timesheets" ? 2_000 : 20_000);

const mondayOf = (day: string) => daysAfter(day, -((new Date(day).getUTCDay() + 6) % 7));

/**
 * A long report in parts of about one page each, the newest days first. To put all its rows in order again for each page
 * would take longer and longer.
 */
export function partsOf(name: ReportName, { from, to, found }: Pick<Answer, "from" | "to" | "found">): Part[] {
  const weekly = byWeek.includes(name);
  if (!weekly && !byDay.includes(name)) return [{ from, to }];
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
  const fits = Math.max(1, Math.floor((days * rowsAtOnce(name)) / Math.max(1, found)));
  const parts: Part[] = [];
  for (let last = to; last >= from;) {
    let first = daysAfter(last, 1 - fits);
    // A week is never cut in two.
    if (weekly) first = mondayOf(first);
    parts.push({ from: first < from ? from : first, to: last });
    last = daysAfter(first, -1);
  }
  return parts;
}

export async function* partAfterPart(name: ReportName, report: Answer, get: GetRows) {
  const size = rowsAtOnce(name);
  for (const part of partsOf(name, report))
    for (let page = 1; ; page++) {
      const rows = await get(page, size, part);
      yield* rows;
      if (rows.length < size) break;
    }
}
