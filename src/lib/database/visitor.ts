import "server-only";

import { headers } from "next/headers";

/** The address the person typed, such as work.daydesk.in. Capitals and a last dot are allowed there and change nothing. */
export const hostIn = (sent: Pick<Headers, "get">) =>
  (sent.get("x-forwarded-host") ?? sent.get("host") ?? "").split(":")[0]!.toLowerCase().replace(/\.$/, "");

export const siteHost = async () => hostIn(await headers());

/** The page a person asked for. The proxy writes it down, because a page can't see its own address. */
export const askedPageHeader = "x-daydesk-page";
export const askedPage = async () => (await headers()).get(askedPageHeader) ?? undefined;

/** The visitor's network address. Only Vercel's own header is trusted, because anyone can send the others. */
export const addressIn = (sent: Pick<Headers, "get">) => (process.env.VERCEL ? sent.get("x-real-ip") : null);

export const visitorAddress = async () => addressIn(await headers());
