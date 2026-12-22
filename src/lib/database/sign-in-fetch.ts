import { publishableKey, serverKey } from "./keys";

/**
 * Supabase limits sign-ins and renewals by network address. It would see Vercel's address, which every customer shares,
 * so for those two it is told the visitor's own. It only believes a request that carries the server key.
 * Everything else a person asks goes out with the public key and their own sign-in.
 */
export const signInFetch =
  (visitor: string | null): typeof fetch =>
  (to, init) => {
    const key = serverKey();
    const { pathname } = new URL(to instanceof Request ? to.url : to);
    if (!visitor || !key || !["/auth/v1/token", "/auth/v1/verify"].includes(pathname)) return fetch(to, init);
    const headers = new Headers(init?.headers);
    headers.set("apikey", key);
    if (headers.get("authorization") === `Bearer ${publishableKey()}`) headers.set("authorization", `Bearer ${key}`);
    headers.set("sb-forwarded-for", visitor);
    return fetch(to, { ...init, headers });
  };
