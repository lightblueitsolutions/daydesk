/** Stands in for the browsers' own message services: keeps what it gets, still locked. Run by Playwright. */
import { createServer } from "node:http";
import { pushPort } from "./stand-ins.ts";

const sent: { path: string; body: string }[] = [];

createServer(async (request, response) => {
  if (request.method === "POST") {
    const pieces: Buffer[] = [];
    for await (const piece of request) pieces.push(piece);
    // As such a service answers when the browser took its permission back.
    if (request.url!.startsWith("/gone")) response.statusCode = 410;
    else response.statusCode = 201;
    sent.push({ path: request.url!, body: Buffer.concat(pieces).toString("base64") });
    return void response.end();
  }
  response.setHeader("content-type", "application/json");
  response.end(JSON.stringify(sent));
}).listen(pushPort, "127.0.0.1");
