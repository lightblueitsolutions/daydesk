type Sent = Pick<Headers, "get">;

/**
 * Where AI apps find DayDesk. On the live site it is always the same address, whatever the visitor typed, because each
 * key is good for that one only. daydesk.in itself sends everyone on to www, and an app would lose its key on the way.
 */
export function siteOrigin(sent: Sent) {
  if (process.env.VERCEL_ENV === "production") return "https://www.daydesk.in";
  const host = sent.get("x-forwarded-host") ?? sent.get("host") ?? "localhost";
  return `${process.env.VERCEL ? "https" : "http"}://${host}`;
}

export const connectorPath = "/connect-ai";
export const connectorAddress = (sent: Sent) => siteOrigin(sent) + connectorPath;
/** The person's own page about assistants. */
export const assistantPage = "/me-ai";
