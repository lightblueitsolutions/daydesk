import { asServer, run } from "@/lib/database/clients";
import { closed, isClosed, readSmall } from "@/modules/ai/oauth";

/** An app that says goodbye (RFC 7009). The answer is the same for a key that isn't known. */
export async function POST(request: Request) {
  if (await isClosed()) return closed();
  const key = new URLSearchParams(await readSmall(request)).get("token");
  if (key) await run(asServer(), "ai_key_end", { key });
  return new Response(null, { status: 200, headers: { "Cache-Control": "no-store" } });
}
