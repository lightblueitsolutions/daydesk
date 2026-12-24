import "server-only";

export type Email = { to: { email: string; name: string }; subject: string; text: string };

const escaped = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const asPage = (text: string) =>
  text
    .split("\n\n")
    .map((part) => `<p>${escaped(part).replaceAll("\n", "<br>")}</p>`)
    .join("");

/** The settings are pasted by hand, so spaces, quotes and what Zoho's page puts around them may come along. */
const pasted = (setting?: string) =>
  setting
    ?.trim()
    .replace(/^"([^"]*)"$/, "$1")
    .trim();

/** Some of Zoho's examples show only the name of the server. */
function wholeAddress(copied: string) {
  const address = new URL(copied.includes("://") ? copied : `https://${copied}`);
  if (address.pathname === "/") address.pathname = "/v1.1/email";
  return address.href;
}

function account() {
  const { EMAIL_API_URL, EMAIL_FROM, ZOHO_CPAAS_EMAIL_KEY } = process.env;
  const address = pasted(EMAIL_API_URL);
  const sender = pasted(EMAIL_FROM)?.match(/^"?(.*?)"?\s*<(.+)>$/);
  const key = pasted(ZOHO_CPAAS_EMAIL_KEY)?.replace(/^zoho-enczapikey\s+/i, "");
  return address && sender && key ? { address: wholeAddress(address), sender, key } : undefined;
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

/** Zoho's own codes for what went wrong, such as SM_151. The rest of its answer may name the person. */
function serviceCodes(answer: string) {
  const codes = new Set(answer.match(/\b[A-Z]{2,4}_\d{3,4}\b/g));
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
    from: { address: sender[2], name: sender[1] },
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
