/** Stands in for the private file store: checks each link as the real one does, and keeps the files. Run by Playwright. */
import { createServer } from "node:http";
import { signedLink } from "../../src/lib/file-store/sign.ts";
import { fileStore, fileStorePort } from "./stand-ins.ts";

type Method = Parameters<typeof signedLink>[0]["method"];
const files = new Map<string, { type: string; body: Buffer }>();
/** The pieces of files that are still coming in. */
const uploads = new Map<string, { type: string; pieces: Map<number, Buffer> }>();
const pairs = {
  [fileStore.CLOUDFLARE_R2_ACCESS_KEY_ID]: {
    secret: fileStore.CLOUDFLARE_R2_SECRET_ACCESS_KEY,
    may: ["GET", "HEAD", "PUT", "POST"],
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
  if (method === "PUT" || method === "POST") {
    const received: Buffer[] = [];
    for await (const piece of request) received.push(piece);
    const body = Buffer.concat(received);
    const type = request.headers["content-type"] ?? "";
    if (link.searchParams.has("uploads")) {
      const id = `upload-${uploads.size + 1}`;
      uploads.set(id, { type, pieces: new Map() });
      return void response.end(
        `<InitiateMultipartUploadResult><UploadId>${id}</UploadId></InitiateMultipartUploadResult>`,
      );
    }
    const uploadId = link.searchParams.get("uploadId");
    if (uploadId) {
      const upload = uploads.get(uploadId);
      if (!upload) return answer(404);
      if (method === "PUT") {
        const number = Number(link.searchParams.get("partNumber"));
        upload.pieces.set(number, body);
        response.setHeader("ETag", `"piece-${number}"`);
        return answer(200);
      }
      const named = [...body.toString().matchAll(/<PartNumber>(\d+)<\/PartNumber><ETag>"piece-(\d+)"<\/ETag>/g)];
      const pieces = named.map(([, number, tag]) => (number === tag ? upload.pieces.get(Number(number)) : undefined));
      // The real store wants pieces of 5 MB and more, all of one size. Only the last may be smaller.
      const [first] = pieces;
      const right = pieces.every(
        (piece, at) =>
          piece && (at === pieces.length - 1 || (piece.length === first!.length && piece.length >= 5 * 1024 * 1024)),
      );
      if (!first || !right) return answer(400);
      files.set(link.pathname, { type: upload.type, body: Buffer.concat(pieces as Buffer[]) });
      uploads.delete(uploadId);
      return void response.end("<CompleteMultipartUploadResult/>");
    }
    files.set(link.pathname, { type, body });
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
