import type { NextRequest } from "next/server";
import { asPerson, run, sessionEnded } from "@/lib/database/clients";
import { chosenDay, dateIn } from "@/modules/activity/day";
import { asCsv } from "@/modules/audit/entry";
import { getWords } from "@/modules/company/mine";
import type { Me } from "@/modules/me/data";
import { failed } from "@/modules/sign-in/server";
import { asRows, shownOf, type CheckLine } from "@/modules/work/checks";
import { getChecks, getWorkMenu } from "@/modules/work/data";

const notFound = () => new Response("Not found", { status: 404 });
const atOnce = 1000;

/** What the check found on one day as a file for Excel, with the results that the page shows. */
export async function GET(request: NextRequest) {
  const asked = request.nextUrl.searchParams;
  try {
    const [me, menu, { task }] = await Promise.all([run<Me | null>(await asPerson(), "me"), getWorkMenu(), getWords()]);
    if (!menu || !me?.rights.includes("checks.view")) return notFound();
    const day = chosenDay(asked.get("day") ?? undefined, dateIn(me.time_zone));
    const show = shownOf(asked.get("show"));
    const lines: CheckLine[] = [];
    for (let page = 1, more = true; more; page++) {
      const next = await getChecks({ day, show, page, size: atOnce });
      lines.push(...next.lines);
      more = next.lines.length === atOnce;
    }
    return new Response(asCsv(asRows(lines, me.time_zone, task.One)), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        // words-ok: the name of a file
        "content-disposition": `attachment; filename="task-vs-activity-${day}.csv"`,
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    if (sessionEnded(error)) return notFound();
    failed(error, "");
    return new Response("Couldn't make the file. Try again.", { status: 500 });
  }
}
