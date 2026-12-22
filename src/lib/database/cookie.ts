import type { CookieOptionsWithName } from "@supabase/ssr";

export const signInCookie = "daydesk-sign-in";

/** One sign-in serves Monitor and Work, so on the live addresses the cookie belongs to daydesk.in as a whole. */
export const cookieDomain = (host: string) => (/(^|\.)daydesk\.in$/.test(host) ? "daydesk.in" : undefined);

/** Scripts on the page can't read it. It lasts 7 days from the last use. */
export const cookieOptions = (host: string): CookieOptionsWithName => ({
  name: signInCookie,
  domain: cookieDomain(host),
  path: "/",
  httpOnly: true,
  sameSite: "lax",
  secure: Boolean(process.env.VERCEL),
  maxAge: 7 * 24 * 60 * 60,
});
