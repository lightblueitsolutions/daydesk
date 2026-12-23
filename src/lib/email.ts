import "server-only";

export type Email = { to: { email: string; name: string }; subject: string; text: string };

const escaped = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const asPage = (text: string) =>
  text
    .split("\n\n")
    .map((part) => `<p>${escaped(part).replaceAll("\n", "<br>")}</p>`)
    .join("");

function account() {
  const { EMAIL_API_URL: address, EMAIL_FROM: from, ZOHO_CPAAS_EMAIL_KEY: key } = process.env;
  const sender = from?.match(/^(.*?)\s*<(.+)>$/);
  return address && sender && key ? { address, sender, key } : undefined;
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
      (answer) =>
        answer.ok ? undefined : new NotSent(`answered_${answer.status}`, `The email service answered ${answer.status}`),
      () => new NotSent("no_answer", "The email service didn't answer"),
    );
  let failure = await send();
  if (failure && !once) failure = await send();
  if (failure) throw failure;
}
