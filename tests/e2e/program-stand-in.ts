import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { programPort } from "./stand-ins.ts";

/** Stands in for the releases of the Windows program. A real one is about 170 MB. */
const file = Buffer.alloc(3_000_000, "made up");
const about = { version: "0.1.7", bytes: file.length, sha256: createHash("sha256").update(file).digest("hex") };
const files: Record<string, Buffer> = {
  "/releases/latest/download/program.json": Buffer.from(JSON.stringify(about)),
  "/releases/download/windows-v0.1.7/DayDeskDeviceManager.exe": file,
};

createServer((request, response) => {
  const found = files[request.url ?? ""];
  if (!found) return void response.writeHead(404).end();
  response.writeHead(200, { "content-length": found.length }).end(found);
}).listen(programPort, "127.0.0.1");
