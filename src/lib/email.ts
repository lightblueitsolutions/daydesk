import "server-only";

export type Email = { to: { email: string; name: string }; subject: string; text: string };

const escaped = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const asPage = (text: string) =>
  text
    .split("\n\n")
    .map((part) => `<p>${escaped(part).replaceAll("\n", "<br>")}</p>`)
    .join("");

const pairs: Record<string, string> = { '"': '"', "'": "'", "“": "”", "‘": "’" };

/** The settings are pasted by hand, so spaces and quotes may come along. */
function pasted(setting = ""): string {
  const text = setting.trim();
  return text.length > 1 && pairs[text[0]!] === text.at(-1) ? pasted(text.slice(1, -1)) : text;
}

/** Some of Zoho's examples show only the name of the server. The token never travels unlocked, so it has to be https. */
function wholeAddress(copied: string) {
  const text = copied.includes("://") ? copied : `https://${copied}`;
  const address = URL.canParse(text) ? new URL(text) : undefined;
  if (!address || address.username || !(address.hostname.includes(".") || address.hostname === "localhost"))
    return undefined;
  if (address.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(address.hostname)) return undefined;
  return address.origin + (address.pathname.replace(/\/+$/, "") || "/v1.1/email");
}

/** "Name <address>", or the address alone. */
function senderOf(copied: string) {
  const [, name, address] = copied.match(/^(.*?)\s*<\s*([^<>]+?)\s*>$/) ?? [undefined, "", copied];
  return /^[^<>\s:@]+@[^<>\s:@]+\.[^<>\s:@]+$/.test(address!)
    ? { name: pasted(name) || "DayDesk", address: address! }
    : undefined;
}

/** A setting that can't be right counts as missing. Its value is never told, as it may be the token in the wrong box. */
function account() {
  const { EMAIL_API_URL, EMAIL_FROM, ZOHO_CPAAS_EMAIL_KEY } = process.env;
  const address = wholeAddress(pasted(EMAIL_API_URL));
  const sender = senderOf(pasted(EMAIL_FROM));
  const key = pasted(pasted(ZOHO_CPAAS_EMAIL_KEY).replace(/^(authorization:\s*)?zoho-enczapikey(\s+|$)/i, ""));
  // One run of plain characters, and not the address or the sender in the wrong box.
  const canBeKey = /^[\x21-\x7e]+$/.test(key) && !/:\/\/|@/.test(key);
  return address && sender && canBeKey ? { address, sender, key } : undefined;
}

export const emailIsSetUp = () => account() !== undefined;

/** A message that didn't leave. `reason` is what the delivery log keeps. */
export class NotSent extends Error {
  constructor(
    readonly reason: string,
    message: string,
  ) {
    super(message);
  }
}

/** Zoho's own codes for what went wrong, such as SMI_115. The rest of its answer may name the person. */
function serviceCodes(answer: string) {
  const codes = new Set<string>();
  try {
    JSON.parse(answer, (name, value) => {
      if (/^(error_)?code$/.test(name) && /^[A-Z]{2,4}_\d{3,4}$/.test(value)) codes.add(value);
      return value;
    });
  } catch {
    return "";
  }
  return codes.size ? ` (${[...codes].slice(0, 4).join(", ")})` : "";
}

/** The demo company's people are made up, and nobody can own a .example address. */
export const isMadeUp = (address: string) => address.endsWith(".example");

/**
 * The one place that sends email (04-architecture.md section 6.1). It tries twice, unless something else does that.
 * Errors never name the person.
 */
export async function sendEmail({ to, subject, text }: Email, { once = false } = {}) {
  if (isMadeUp(to.email)) return;
  const ready = account();
  if (!ready) throw new Error("Email isn't set up yet");
  const { address, sender, key } = ready;
  const body = JSON.stringify({
    from: sender,
    to: [{ email_address: { address: to.email, name: to.name } }],
    subject,
    textbody: text,
    htmlbody: asPage(text),
    track_opens: false,
    track_clicks: false,
  });
  const send = () =>
    fetch(address, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Zoho-enczapikey ${key}` },
      body,
      signal: AbortSignal.timeout(10_000),
    }).then(
      async (answer) => {
        if (answer.ok) return undefined;
        const codes = serviceCodes(await answer.text().catch(() => ""));
        return new NotSent(`answered_${answer.status}`, `The email service answered ${answer.status}${codes}`);
      },
      () => new NotSent("no_answer", "The email service didn't answer"),
    );
  let failure = await send();
  if (failure && !once) failure = await send();
  if (failure) throw failure;
}
