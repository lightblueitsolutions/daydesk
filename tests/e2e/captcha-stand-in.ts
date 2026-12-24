/**
 * Stands in for Cloudflare's check of the tokens that its box gives. A token starts with "passed" and works once. Run by
 * Playwright. It answers as Cloudflare did when its published test keys were tried.
 */
import { createServer } from "node:http";
import { captcha, captchaPort } from "./stand-ins.ts";

const used = new Set<string>();

function mistake(typed: URLSearchParams) {
  const token = typed.get("response");
  if (!token) return "missing-input-response";
  if (typed.get("secret") !== captcha.CLOUDFLARE_TURNSTILE_SECRET_KEY) return "invalid-input-secret";
  if (!token.startsWith("passed")) return "invalid-input-response";
  if (used.has(token)) return "timeout-or-duplicate";
  used.add(token);
}

createServer(async (request, response) => {
  let body = "";
  for await (const piece of request) body += piece;
  const wrong = mistake(new URLSearchParams(body));
  response.setHeader("content-type", "application/json");
  response.end(JSON.stringify({ success: !wrong, "error-codes": wrong ? [wrong] : [] }));
}).listen(captchaPort, "127.0.0.1");
