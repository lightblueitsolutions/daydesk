import { createServerClient } from "@supabase/ssr";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { cookieDomain, cookieOptions, signInCookie } from "@/lib/database/cookie";
import { databaseUrl, publishableKey } from "@/lib/database/keys";
import { askedPageHeader, hostIn } from "@/lib/database/visitor";
import { firstPage, isAppPage, landing, signInPage } from "@/modules/sign-in/addresses";

const signIn = "/sign-in";
const newPassword = "/change-password";

/** Stands before every page: it renews the sign-in, and sends a person where they have to go first. */
export async function proxy(request: NextRequest) {
  const { pathname, search, searchParams } = request.nextUrl;
  const behindSignIn = pathname === "/" || pathname === newPassword || isAppPage(pathname);
  // Saving renews the sign-in and checks the session itself. Unknown addresses go on to "Page not found".
  if (request.method !== "GET" || !(behindSignIn || pathname === signIn)) return NextResponse.next();

  const go = (to: string) => NextResponse.redirect(new URL(to, request.nextUrl));
  const asked = isAppPage(pathname) ? pathname + search : "/";
  const ours = request.cookies.getAll().filter(({ name }) => name.startsWith(signInCookie));
  if (!ours.length) return behindSignIn ? go(signInPage({ next: asked })) : NextResponse.next();

  const session = await checkSession(request);
  const goOn = () => {
    const headers = new Headers(request.headers);
    headers.set(askedPageHeader, asked);
    return NextResponse.next({ request: { headers } });
  };
  const answer = () => {
    if (session.state === "ended") return behindSignIn ? go(signInPage({ next: asked, say: "ended" })) : goOn();
    if (session.state === "unknown") return pathname === "/" ? go(firstPage) : goOn();
    if (session.state === "new password")
      return pathname === newPassword
        ? goOn()
        : go(asked === "/" ? newPassword : `${newPassword}?${new URLSearchParams({ next: asked })}`);
    if (pathname === signIn || pathname === "/") return go(landing(searchParams.get("next")));
    return pathname === newPassword ? go(firstPage) : goOn();
  };
  const response = answer();
  const domain = cookieDomain(hostIn(request.headers));
  if (session.state === "ended") {
    for (const { name } of ours) response.cookies.set({ name, value: "", maxAge: 0, path: "/", domain });
  } else {
    for (const { name, value, options } of session.changed) response.cookies.set(name, value, options);
  }
  return response;
}

type State = "ended" | "new password" | "signed in" | "unknown";

/** Asks the database on each full page load. Moving between pages only renews the sign-in: every read checks it anyway. */
async function checkSession(request: NextRequest) {
  const changed: { name: string; value: string; options: object }[] = [];
  const person = createServerClient(databaseUrl(), publishableKey(), {
    cookieOptions: cookieOptions(hostIn(request.headers)),
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookies) => {
        for (const cookie of cookies) {
          request.cookies.set(cookie.name, cookie.value);
          changed.push(cookie);
        }
      },
    },
  });
  const state = async (): Promise<State> => {
    const { data, error } = await person.auth.getSession();
    // Nobody is signed out because the internet or the database had a bad moment.
    if (error && isAuthRetryableFetchError(error)) return "unknown";
    if (!data.session) return "ended";
    if (request.headers.get("sec-fetch-dest") === "empty") return "unknown";
    const check = await person.rpc("session_check");
    if (check.error) return check.status === 401 ? "ended" : "unknown";
    if (!check.data) return "ended";
    return check.data.must_change_password ? "new password" : "signed in";
  };
  return { state: await state(), changed };
}

export const config = {
  matcher: ["/((?!api/|_next/|fixtures/|icon.svg).*)"],
};
