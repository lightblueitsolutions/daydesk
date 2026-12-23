import { askTimer } from "@/modules/work/data";

/** What the person's timer does now, for a page that has been open for a while. It doesn't count as using DayDesk. */
export async function GET() {
  const timer = await askTimer();
  const headers = { "cache-control": "no-store" };
  if (timer === "ended") return new Response(null, { status: 401, headers });
  return timer ? Response.json(timer, { headers }) : new Response(null, { status: 503, headers });
}
