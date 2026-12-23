import type { NextRequest } from "next/server";
import { asPerson, run, sessionEnded } from "@/lib/database/clients";
import { dateIn } from "@/modules/activity/day";
import { asCsv } from "@/modules/audit/entry";
import { getWords } from "@/modules/company/mine";
import type { Me } from "@/modules/me/data";
import { failed } from "@/modules/sign-in/server";
import { getSheet, getSheets, getWorkMenu } from "@/modules/work/data";
import { listRows, sheetLook, sheetRows, type SheetLine, type SheetLook } from "@/modules/work/reconcile";

const notFound = () => new Response("Not found", { status: 404 });
// The database works out each unsent timesheet anew, so a big company is asked for in parts.
const atOnce = 200;

/** The timesheets of a week as a file for Excel: the list, or the one timesheet that the page shows. */
export async function GET(request: NextRequest) {
  try {
    const [me, menu, { task }] = await Promise.all([run<Me | null>(await asPerson(), "me"), getWorkMenu(), getWords()]);
    if (!menu || !me) return notFound();
    const asked = Object.fromEntries(request.nextUrl.searchParams);
    const look = sheetLook(asked, dateIn(me.time_zone));
    const rows = await rowsOf(look, task.One);
    if (!rows) return notFound();
    return new Response(asCsv(rows), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="timesheets-${look.week}.csv"`,
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    if (sessionEnded(error)) return notFound();
    failed(error, "");
    return new Response("Couldn't make the file. Try again.", { status: 500 });
  }
}

async function rowsOf(look: SheetLook, task: string) {
  if (look.who || look.tab === "mine") {
    const sheet = await getSheet(look.week, look.who);
    return sheet && sheetRows(sheet, task);
  }
  const lines: SheetLine[] = [];
  for (let page = 1, more = true; more; page++) {
    const next = await getSheets({ week: look.week, page, size: atOnce });
    if (!next) return undefined;
    lines.push(...next.lines);
    more = next.lines.length === atOnce;
  }
  return listRows(lines, look.week);
}
