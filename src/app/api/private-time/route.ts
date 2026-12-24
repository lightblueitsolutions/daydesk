import { askPrivateTime } from "@/modules/private-time/data";

/** Whether the person's Private time is on, for a page that has been open for a while. It doesn't count as using DayDesk. */
export async function GET() {
  const times = await askPrivateTime();
  const headers = { "cache-control": "no-store" };
  if (times === "ended") return new Response(null, { status: 401, headers });
  return times ? Response.json(times, { headers }) : new Response(null, { status: 503, headers });
}
