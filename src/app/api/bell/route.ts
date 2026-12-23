import { getBell } from "@/modules/notices/bell-data";

/** What the bell holds now, for a page that has been open for a while. It doesn't count as using DayDesk. */
export async function GET() {
  return Response.json(await getBell(), { headers: { "cache-control": "no-store" } });
}
