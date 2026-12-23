import { asServer, run } from "@/lib/database/clients";
import { addressIn } from "@/lib/database/visitor";
import { closed, isClosed, isReturnAddress, readSmall, refused, said } from "@/modules/ai/oauth";

type Asked = { client_name?: unknown; redirect_uris?: unknown };
type Made = { id: string; name: string } | { wait_seconds: number };

/** An AI app introduces itself. It gets a number, and no rights: those come from a person who presses Allow. */
export async function POST(request: Request) {
  if (await isClosed()) return closed();
  const asked = await readSmall(request)
    .then((text) => JSON.parse(text ?? "") as Asked | null)
    .catch(() => null);
  const back = asked?.redirect_uris;
  if (!Array.isArray(back) || !back.length || back.length > 5 || !back.every(isReturnAddress))
    return refused("invalid_redirect_uri", "Give 1 to 5 https addresses, or addresses on this computer.");
  const made = await run<Made>(asServer(), "ai_app_add", {
    called:
      typeof asked?.client_name === "string"
        ? asked.client_name.replaceAll("\0", "").toWellFormed().slice(0, 200)
        : null,
    return_to: back,
    from_ip: addressIn(request.headers),
  });
  if ("wait_seconds" in made)
    return said(429, { error: "temporarily_unavailable" }, { "Retry-After": String(made.wait_seconds) });
  return said(201, {
    client_id: made.id,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: made.name,
    redirect_uris: back,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  });
}
