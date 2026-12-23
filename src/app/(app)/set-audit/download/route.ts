import type { NextRequest } from "next/server";
import { asPerson, run, sessionEnded } from "@/lib/database/clients";
import { getEntries, noteDownload } from "@/modules/audit/data";
import { asCsv, isKind, type EntryRow } from "@/modules/audit/entry";
import type { Me } from "@/modules/me/data";
import { failed } from "@/modules/sign-in/server";

const notFound = () => new Response("Not found", { status: 404 });
const atOnce = 1000;
/** Far more than five years of a company's entries. It only keeps one file from taking a server for itself. */
const most = 200_000;

/** The audit trail as a file for Excel, with the entries that the page shows. */
export async function GET(request: NextRequest) {
  const kind = request.nextUrl.searchParams.get("kind") ?? "all";
  if (!isKind(kind)) return notFound();
  try {
    const me = await run<Me | null>(await asPerson(), "me");
    if (!me?.rights.includes("audit.export")) return notFound();
    const rows: EntryRow[] = [];
    for (let more = true; more && rows.length < most;) {
      const next = await getEntries(kind, me.time_zone, atOnce, rows.at(-1)?.id);
      rows.push(...next);
      more = next.length === atOnce;
    }
    await noteDownload(kind);
    const file = asCsv([
      ["When", "Who", "What", "Detail"],
      ...rows.map((row) => [row.when, row.who, row.what, row.detail]),
    ]);
    // Today, as people write it in file names: 2026-12-22.
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: me.time_zone }).format(new Date());
    return new Response(file, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="audit-trail-${today}.csv"`,
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    if (sessionEnded(error)) return notFound();
    failed(error, "");
    return new Response("Couldn't make the file. Try again.", { status: 500 });
  }
}
