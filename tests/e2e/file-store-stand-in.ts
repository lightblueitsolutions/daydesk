/** Stands in for the private file store: checks each link as the real one does, and keeps the files. Run by Playwright. */
import { createServer } from "node:http";
import { signedLink } from "../../src/lib/file-store/sign.ts";
import { fileStore, fileStorePort } from "./stand-ins.ts";

type Method = Parameters<typeof signedLink>[0]["method"];
const files = new Map<string, { type: string; body: Buffer }>();
const pairs = {
  [fileStore.CLOUDFLARE_R2_ACCESS_KEY_ID]: {
    secret: fileStore.CLOUDFLARE_R2_SECRET_ACCESS_KEY,
    may: ["GET", "HEAD", "PUT"],
  },
  [fileStore.CLOUDFLARE_R2_CLEANUP_ACCESS_KEY_ID]: {
    secret: fileStore.CLOUDFLARE_R2_CLEANUP_SECRET_ACCESS_KEY,
    may: ["DELETE"],
  },
};

/** Whether the link was signed with a key that may do this, for exactly this request, and hasn't ended. */
function isRight(method: string, link: URL, headers: Record<string, unknown>) {
  const { "X-Amz-Signature": signature, ...query } = Object.fromEntries(link.searchParams);
  const [key, , region] = (query["X-Amz-Credential"] ?? "").split("/");
  const pair = pairs[key ?? ""];
  const signedAt = (query["X-Amz-Date"] ?? "").replace(
    /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/,
    "$1-$2-$3T$4:$5:$6Z",
  );
  const seconds = Number(query["X-Amz-Expires"]);
  if (!pair?.may.includes(method) || !(Date.parse(signedAt) + seconds * 1000 > Date.now())) return false;
  const names = query["X-Amz-SignedHeaders"]!.split(";").filter((name) => name !== "host");
  const again = signedLink({
    method: method as Method,
    address: link.origin + link.pathname,
    key: key!,
    secret: pair.secret,
    region: region!,
    seconds,
    now: new Date(signedAt),
    headers: Object.fromEntries(names.map((name) => [name, String(headers[name])])),
    query,
  });
  return new URL(again).searchParams.get("X-Amz-Signature") === signature;
}

createServer(async (request, response) => {
  const link = new URL(request.url!, fileStore.FILE_STORE_ADDRESS);
  const method = request.method!;
  // As the real store is set up: a page of the site may send files to it.
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Methods", "GET, HEAD, PUT");
  response.setHeader("Access-Control-Allow-Headers", "content-type");
  const answer = (status: number) => void response.writeHead(status).end();
  if (method === "OPTIONS") return answer(204);
  if (link.pathname === "/") return answer(200);
  if (!isRight(method, link, request.headers)) return answer(403);
  if (method === "PUT") {
    const pieces: Buffer[] = [];
    for await (const piece of request) pieces.push(piece);
    files.set(link.pathname, { type: request.headers["content-type"] ?? "", body: Buffer.concat(pieces) });
    return answer(200);
  }
  if (method === "DELETE") {
    files.delete(link.pathname);
    return answer(204);
  }
  const file = files.get(link.pathname);
  if (!file) return answer(404);
  const saveAs = link.searchParams.get("response-content-disposition");
  // A player asks for the part that it needs.
  const [, first, last] = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? "") ?? [];
  const from = Number(first ?? 0);
  const body = file.body.subarray(from, last ? Number(last) + 1 : undefined);
  response.writeHead(first ? 206 : 200, {
    "Content-Type": file.type,
    "Content-Length": body.length,
    "Accept-Ranges": "bytes",
    ...(first && { "Content-Range": `bytes ${from}-${from + body.length - 1}/${file.body.length}` }),
    ...(saveAs && { "Content-Disposition": saveAs }),
  });
  response.end(method === "HEAD" ? undefined : body);
}).listen(fileStorePort, "127.0.0.1");
