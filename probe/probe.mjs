import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { chromium } from "playwright";
const verify = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const pass = "1x0000000000000000000000000000000AA";
for (const [name, secret, response] of [
  ["good", pass, "XXXX.DUMMY.TOKEN.XXXX"], ["empty response", pass, ""], ["no response field", pass, undefined],
  ["wrong secret", "0x4AAAAAAAwrongwrongwrongwrongwrongw", "x"], ["wrong secret, empty", "0x4AAAAAAAwrongwrongwrongwrongwrongw", ""],
  ["nonsense secret", "abc", ""], ["long token", pass, "a".repeat(5000)], ["odd token", pass, "\u0000é\n"], ["fail", "2x0000000000000000000000000000000AA", "XXXX.DUMMY.TOKEN.XXXX"], ["fail, empty", "2x0000000000000000000000000000000AA", ""], ["spent", "3x0000000000000000000000000000000AA", "XXXX.DUMMY.TOKEN.XXXX"],
]) {
  const body = new URLSearchParams({ secret, ...(response !== undefined && { response }) });
  const answer = await fetch(verify, { method: "POST", body });
  console.log(name, answer.status, await answer.text());
}
const sha = (t) => `'sha256-${createHash("sha256").update(t).digest("base64")}'`;
const script = `
const log = (...a) => console.log("EVENT", ...a.map(String), Math.round(performance.now()));
window.ready = () => {
  const box = document.getElementById("box");
  const id = turnstile.render(box, { sitekey: document.body.dataset.key, appearance: "interaction-only", size: "flexible", "response-field": false, theme: "dark",
    callback: (t) => log("token", t), "error-callback": (c) => { log("error", c); return true; }, "expired-callback": () => log("expired"),
    "before-interactive-callback": () => log("before-interactive"), "after-interactive-callback": () => log("after-interactive"), "unsupported-callback": () => log("unsupported") });
  log("rendered", id); window.widget = id;
};`;
const style = "body { font: 16px sans-serif; width: 340px }";
const cf = "https://challenges.cloudflare.com";
const csps = {
  main: `default-src 'self'; script-src 'self' 'unsafe-inline' ${cf}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-src ${cf}; object-src 'none'; base-uri 'self'; frame-ancestors 'none'`,
  console: `default-src 'none'; script-src ${sha(script)} ${cf}; style-src ${sha(style)}; frame-src ${cf}; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
};
createServer((q, a) => {
  const u = new URL(q.url, "http://x");
  if (u.pathname !== "/main" && u.pathname !== "/console") { a.statusCode = 404; return a.end(); }
  const kind = u.pathname.slice(1);
  a.setHeader("content-type", "text/html");
  a.setHeader("content-security-policy", csps[kind]);
  a.setHeader("referrer-policy", kind === "console" ? "no-referrer" : "strict-origin-when-cross-origin");
  const auto = u.searchParams.get("auto");
  a.end(`<!doctype html><html><head><style>${style}</style></head><body data-key="${u.searchParams.get("key")}"><form><p>above</p><div id="box" ${auto ? `class="cf-turnstile" data-sitekey="${u.searchParams.get("key")}" data-appearance="interaction-only" data-theme="light"` : ""}></div><p>below</p></form>
<script>${script}</script><script src="${cf}/turnstile/v0/api.js${auto ? "" : "?render=explicit&onload=ready"}" async defer></script></body></html>`);
}).listen(8099);
const browser = await chromium.launch();
for (const kind of ["main", "console"]) for (const key of ["1x00000000000000000000AA", "2x00000000000000000000AB", "3x00000000000000000000FF", "0x4AAAAAAAwrongwrongwron", "abc"]) for (const auto of kind === "console" ? ["", "1"] : [""]) {
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
  console.log(`--- ${kind} ${key} ${auto && "auto"}`);
  page.on("console", (m) => console.log("  ", m.type(), m.text().slice(0, 400)));
  page.on("pageerror", (e) => console.log("   pageerror", e.message.slice(0, 300)));
  page.on("requestfailed", (r) => console.log("   failed", r.url().slice(0, 90)));
  await page.goto(`http://localhost:8099/${kind}?key=${key}&auto=${auto}`);
  await page.waitForTimeout(4500);
  console.log("   box", JSON.stringify(await page.evaluate(() => { const b = document.getElementById("box"); const r = b.getBoundingClientRect(); return { h: r.height, w: r.width, html: b.innerHTML.slice(0, 500), more: [...document.body.children].map((e) => e.tagName).join(), styles: document.querySelectorAll("style").length }; })));
  if (key.startsWith("1x") && !auto) { await page.evaluate(() => window.turnstile.reset(window.widget)); await page.waitForTimeout(2500); }
  await page.close();
}
await browser.close(); process.exit(0);
