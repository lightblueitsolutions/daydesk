import "server-only";

import { createHash } from "node:crypto";
import { html, raw, type Html, type Part } from "./html";

/**
 * The console is plain on purpose (04-architecture.md section 7): no logo, colours or icons, and nothing of DayDesk's own
 * look. So it is written as plain pages here, and none of the product's styles or scripts load.
 */
const style = `
body { margin: 0 auto; padding: 16px; max-width: 1400px; color: #000; background: #fff; font: 16px/1.5 system-ui, sans-serif; color-scheme: light; }
header { border-bottom: 1px solid #000; margin-bottom: 16px; }
nav { display: flex; flex-wrap: wrap; gap: 4px 20px; align-items: center; margin: 8px 0; }
h1 { font-size: 24px; } h2 { font-size: 20px; }
.box { overflow-x: auto; }
table { border-collapse: collapse; }
th, td { border: 1px solid #767676; padding: 6px 10px; text-align: left; vertical-align: top; }
td { overflow-wrap: break-word; min-width: 80px; max-width: 420px; }
input, select, button { font: inherit; box-sizing: border-box; max-width: 100%; min-height: 32px; }
input:not([type=checkbox]), select { width: 360px; }
form p { margin: 0 0 12px; }
form.row { display: flex; flex-wrap: wrap; gap: 4px 16px; align-items: end; }
form.row input:not([type=checkbox]), form.row select { width: 220px; }
label { display: block; } label.tick { display: inline; }
.hint { display: block; } .problem, .soon { color: #b00000; }
.problem { display: block; font-weight: bold; }
details { border: 1px solid #767676; margin: 0 0 8px; padding: 8px 12px; } summary { cursor: pointer; }
details form { margin-top: 12px; }
dl { display: grid; grid-template-columns: max-content 1fr; gap: 4px 20px; } dd { margin: 0; overflow-wrap: anywhere; }
@media (max-width: 480px) { dl { grid-template-columns: 1fr; } dd { margin-bottom: 8px; } }
`;

const script = `
document.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (button?.dataset.copy) navigator.clipboard.writeText(button.dataset.copy).then(() => { button.textContent = "Copied"; });
  if (button?.dataset.shows) {
    const box = document.getElementById(button.dataset.shows);
    box.type = box.type === "password" ? "text" : "password";
    button.textContent = box.type === "password" ? "Show" : "Hide";
  }
});
let sending = false;
document.addEventListener("submit", (event) => {
  if (sending) return event.preventDefault();
  sending = true;
  const form = event.target;
  const box = form.querySelector(".cf-turnstile");
  const checked = () => form.querySelector("[name=cf-turnstile-response]")?.value;
  if (!box || checked()) return;
  // Cloudflare isn't done yet. While its box shows, it asks something.
  event.preventDefault();
  const button = event.submitter;
  const words = button.textContent;
  button.textContent = "Checking\u2026";
  let end = Date.now() + 10000;
  const look = setInterval(() => {
    if (box.offsetHeight) end = Date.now() + 10000;
    if (!checked() && Date.now() < end) return;
    clearInterval(look);
    button.textContent = words;
    form.submit();
  }, 100);
});
addEventListener("pageshow", () => { sending = false; });
`;

const sha = (text: string) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;

const captcha = "https://challenges.cloudflare.com";

/** Only the sign-in lets Cloudflare in, for its check that a person is there. */
const contentSecurityPolicy = (withCaptcha: boolean) =>
  [
    "default-src 'none'",
    `script-src ${sha(script)}${withCaptcha ? ` ${captcha}` : ""}`,
    `style-src ${sha(style)}`,
    ...(withCaptcha ? [`frame-src ${captcha}`] : []),
    "form-action 'self'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join("; ");

const safety = {
  "content-security-policy": contentSecurityPolicy(false),
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-robots-tag": "noindex, nofollow",
  "x-content-type-options": "nosniff",
  "strict-transport-security": "max-age=63072000; includeSubDomains",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
};

const answer = (status: number, body: string | null, more: Record<string, string>) =>
  new Response(body, { status, headers: { ...safety, ...more } });

export const plain = (status: number, words: string) =>
  answer(status, words, { "content-type": "text/plain; charset=utf-8" });

export const notFound = () => plain(404, "Not found");

/** Moves on to another page after a form, so that a reload doesn't send the form again. */
export const go = (to: string) => answer(303, null, { location: to });

export const menu = [
  ["/", "Customers"],
  ["/seat-requests", "Seat requests"],
  ["/usage", "Usage"],
  ["/prices", "Prices"],
  ["/banners", "Banners"],
  ["/program-updates", "Program updates"],
  ["/support-access", "Support access"],
  ["/activity", "Activity"],
  ["/backup-codes", "Backup codes"],
] as const;

export type Shown = {
  title: string;
  body: Html;
  /** Only for someone who is signed in. It never stands on a page that a stranger can open. */
  productId?: string;
  /** What just happened, such as "Customer locked." */
  done?: Part;
  problem?: Part;
  status?: number;
  /** The page has a place for Cloudflare's box. */
  withCaptcha?: boolean;
};

export function page(shown: Shown) {
  const { title, body, productId, done, problem, status = problem ? 422 : 200, withCaptcha = false } = shown;
  const written = html`<!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>${title} · Admin console</title>
        ${raw(`<style>${style}</style>`)}
      </head>
      <body>
        <header>
          <div>Admin console${productId && html` · DayDesk · ${productId}`}</div>
          ${
            productId &&
            html`<nav aria-label="Pages">
              ${menu.map(([to, name]) => html`<a href="${to}">${name}</a> `)}
              <form method="post" action="/sign-out"><button>Sign out</button></form>
            </nav>`
          }
        </header>
        <main>
          <h1>${title}</h1>
          ${done && html`<p role="status"><b>${done}</b></p>`}
          ${problem && html`<p role="alert" class="problem">${problem}</p>`} ${body}
        </main>
        ${raw(`<script>${script}</script>`)}
        ${withCaptcha && raw(`<script src="${captcha}/turnstile/v0/api.js" async defer></script>`)}
      </body>
    </html>`;
  return answer(status, String(written), {
    "content-type": "text/html; charset=utf-8",
    "content-security-policy": contentSecurityPolicy(withCaptcha),
  });
}
