import type { NextRequest } from "next/server";
import { asPerson, run, sessionEnded } from "@/lib/database/clients";
import { isVersion, openProgram } from "@/lib/program";
import type { Me } from "@/modules/me/data";
import { mayDownload } from "@/modules/pcs/pc";
import { failed } from "@/modules/sign-in/server";

const answer = (status: number) => new Response(null, { status, headers: { "cache-control": "no-store" } });

/** For a slow line: 70 MB in 5 minutes need 2 Mbit a second. */
export const maxDuration = 300;

/** One version of the Windows program, packed. The page unpacks it and gives it its name (download.tsx). */
export async function GET(request: NextRequest) {
  const version = request.nextUrl.searchParams.get("version") ?? "";
  if (!isVersion(version)) return answer(404);
  try {
    const me = await run<Me | null>(await asPerson(), "me");
    if (!me) return answer(401);
    if (!mayDownload(me.rights)) return answer(404);
    return new Response(await openProgram(version), {
      headers: { "content-type": "application/gzip", "cache-control": "no-store" },
    });
  } catch (error) {
    if (sessionEnded(error)) return answer(401);
    failed(error, "");
    return answer(503);
  }
}
