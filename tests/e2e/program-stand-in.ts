import { createServer } from "node:http";
import { gzipSync } from "node:zlib";
import { programPort } from "./stand-ins.ts";

/** Stands in for the releases of the Windows program. A real one is about 170 MB, and 70 when it is packed. */
const file = Buffer.alloc(3_000_000, "made up");
const packed = gzipSync(file);
const about = { version: "0.1.7", bytes: file.length, packed: packed.length };
const files: Record<string, Buffer> = {
  "/releases/latest/download/program.json": Buffer.from(JSON.stringify(about)),
  "/releases/download/windows-v0.1.7/DayDeskDeviceManager.exe.gz": packed,
};
let isCutShort = false;

createServer((request, response) => {
  if (request.method === "POST") {
    isCutShort = request.url === "/cut-short";
    return void response.end();
  }
  const found = files[request.url ?? ""];
  if (!found) return void response.writeHead(404).end();
  const sent = isCutShort && found === packed ? packed.subarray(0, 2000) : found;
  response.writeHead(200, { "content-length": sent.length }).end(sent);
}).listen(programPort, "127.0.0.1");
