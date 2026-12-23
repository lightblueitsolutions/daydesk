import type { NextRequest } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { sessionEnded } from "@/lib/database/clients";
import { getBoard } from "@/modules/overview/data";
import { idOf } from "@/modules/overview/overview";
import { pageOf } from "@/ui/pager";

/** The board as it is now, for a page that has been open for a while. It doesn't count as using DayDesk. */
export async function GET({ nextUrl: { searchParams } }: NextRequest) {
  const headers = { "cache-control": "no-store" };
  try {
    const board = await getBoard(idOf(searchParams.get("place")), pageOf(searchParams.get("page")));
    return Response.json(board, { headers });
  } catch (error) {
    if (sessionEnded(error)) return new Response(null, { status: 401, headers });
    Sentry.captureException(error);
    return new Response(null, { status: 503, headers });
  }
}
