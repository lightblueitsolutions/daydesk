import { askBell } from "@/modules/notices/bell-data";

/** What the bell holds now, for a page that has been open for a while. It doesn't count as using DayDesk. */
export async function GET() {
  const bell = await askBell();
  const headers = { "cache-control": "no-store" };
  if (bell === "ended") return new Response(null, { status: 401, headers });
  return bell ? Response.json(bell, { headers }) : new Response(null, { status: 503, headers });
}
