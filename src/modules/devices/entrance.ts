import "server-only";
import { inItsNames } from "@/lib/database/names";

type Values = Record<string, unknown>;

/** What the database says when it refuses, and the answer the Windows program understands. */
const REFUSALS: Record<string, number> = { forbidden: 401, expired: 401, invalid: 400, limit_reached: 429 };

// A busy day's 1,440 minutes and 1,000 changes of app are about 700 KB.
const LARGEST_MESSAGE = 1024 * 1024;

/** The database would take a list or a number as text too, so anything else counts as left out. */
export const text = (value: unknown) => (typeof value === "string" ? value : undefined);

/** The database can't keep an empty character or half of one, and would refuse all that came with it. */
const storable = (value: string) => value.replaceAll("\0", "").toWellFormed();

const answer = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Cache-Control": "no-store", ...(body !== undefined && { "Content-Type": "application/json" }) },
  });

/** The message, or the answer that refuses it. It stops reading as soon as the message is too big. */
async function readMessage(request: Request): Promise<Values | Response> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of request.body ?? []) {
    size += part.length;
    if (size > LARGEST_MESSAGE) return answer(413);
    parts.push(part);
  }
  try {
    const message: unknown = JSON.parse(Buffer.concat(parts).toString("utf8"));
    if (message && typeof message === "object" && !Array.isArray(message)) return message as Values;
  } catch {
    // Falls through to the same answer.
  }
  return answer(400);
}

/**
 * An address that only the Windows program calls. The database function checks the device's key or the company's code and
 * decides everything, so this only translates. It never uses the server key (AD-11), and never logs a key or a code.
 */
export function deviceEntrance(entrance: {
  runs:
    | "device_enrol"
    | "device_check_in"
    | "device_upload_batch"
    | "device_upload_link"
    | "device_clip_link"
    | "device_page_link"
    | "device_update_link"
    | "device_media_done"
    | "device_live_answer"
    | "device_live_pictures"
    | "device_uninstall_request"
    | "device_uninstall_code"
    | "device_uninstall_done";
  needsKey: boolean;
  values: (message: Values, headers: Headers) => Values;
  reply: (result: Values, message: Values) => Values | Promise<Values>;
  /** What a device only noted can hold odd characters. Elsewhere they are a mistake, and refused. */
  mends?: boolean;
  /** False while something that it needs isn't set up. The program then keeps everything and tries again later. */
  isReady?: () => boolean;
}) {
  return async function POST(request: Request): Promise<Response> {
    // Previews share the live database. A test version must not write to it.
    if (process.env.VERCEL_ENV === "preview") return answer(404);
    if (entrance.isReady?.() === false) return answer(503);

    const key = /^Bearer (\S{1,200})$/.exec(request.headers.get("authorization") ?? "")?.[1];
    if (entrance.needsKey && !key) return answer(401);
    const message = await readMessage(request);
    if (message instanceof Response) return message;

    const values = { ...entrance.values(message, request.headers), ...(entrance.needsKey && { device_key: key }) };
    const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!publicKey) throw new Error("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is not set.");
    const ask = async (name: string, all: Values) => {
      const result = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/${name}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: publicKey },
        // A value left out would read as another function, so it goes as empty.
        body: JSON.stringify(all, (_, value: unknown) =>
          typeof value === "string" && entrance.mends ? storable(value) : (value ?? null),
        ),
        cache: "no-store",
        signal: AbortSignal.timeout(20_000),
      });
      if (result.ok) return { result: (await result.json()) as Values, status: 200 };
      const problem = (await result.json().catch(() => ({}))) as { code?: string; message?: string };
      return { problem, status: result.status };
    };
    const { answer: result, own } = await inItsNames(entrance.runs, values, ask, ({ problem }) => problem?.code, true);
    const { problem } = result;
    if (!problem) return answer(200, await entrance.reply(own(result.result) as Values, message));

    const refused = problem.code === "P0001" ? REFUSALS[problem.message ?? ""] : undefined;
    if (refused) return answer(refused);
    // Class 22: a value that isn't what it should be, such as a time that can't be read.
    if (problem.code?.startsWith("22")) return answer(400);
    throw new Error(`${entrance.runs} failed: ${result.status} ${problem.code ?? ""}`);
  };
}
