import { createServerClient } from "@supabase/ssr";
import { isAuthApiError } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { cookieDomain, cookieOptions, signInCookie } from "@/lib/database/cookie";
import { databaseUrl, publishableKey } from "@/lib/database/keys";
import { signInFetch } from "@/lib/database/sign-in-fetch";
import { addressIn, askedPageHeader, hostIn } from "@/lib/database/visitor";
import { within } from "@/lib/within";
import { isConsoleHost } from "@/modules/console/host";
import { firstPage, isAppPage, landing, signInPage } from "@/modules/sign-in/addresses";

const signIn = "/sign-in";
const newPassword = "/change-password";
const lockedPage = "/locked";

/** Stands before every page: it renews the sign-in, and sends a person where they have to go first. */
export async function proxy(request: NextRequest) {
  const { pathname, search, searchParams } = request.nextUrl;
  // DayDesk's own console has its own address, sign-in and pages. Neither side opens anything of the other.
  if (isConsoleHost(request.headers)) return toConsole(request);
  if (/^\/console(\/|$)/i.test(pathname)) return new NextResponse("Not found", { status: 404 });

  const behindSignIn = ["/", newPassword, lockedPage].includes(pathname) || isAppPage(pathname);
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
    if (session.state === "locked") return pathname === lockedPage ? goOn() : go(lockedPage);
    if (pathname === signIn || pathname === "/") return go(landing(searchParams.get("next")));
    return pathname === newPassword || pathname === lockedPage ? go(firstPage) : goOn();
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

function toConsole(request: NextRequest) {
  if (request.nextUrl.pathname === "/robots.txt") return new NextResponse("User-agent: *\nDisallow: /\n");
  const inside = new URL(request.nextUrl);
  inside.pathname = `/console${inside.pathname === "/" ? "" : inside.pathname}`;
  return NextResponse.rewrite(inside);
}

type State = "ended" | "new password" | "locked" | "signed in" | "unknown";
type Changed = { name: string; value: string; options: object }[];

/** Asks the database on each full page load. Moving between pages only renews the sign-in: every read checks it anyway. */
async function checkSession(request: NextRequest): Promise<{ state: State; changed: Changed }> {
  const jar = new Map(request.cookies.getAll().map(({ name, value }) => [name, value]));
  const changed: Changed = [];
  const person = createServerClient(databaseUrl(), publishableKey(), {
    cookieOptions: cookieOptions(hostIn(request.headers)),
    global: { fetch: signInFetch(addressIn(request.headers)) },
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (cookies) => {
        for (const cookie of cookies) jar.set(cookie.name, cookie.value);
        changed.push(...cookies);
      },
    },
  });
  const ask = async (): Promise<State | undefined> => {
    const { data, error } = await person.auth.getSession();
    if (error && !(isAuthApiError(error) && error.status < 500 && error.status !== 429)) return undefined;
    if (!data.session) return "ended";
    // A person who was just turned away comes to the sign-in page. Only the check knows if the company was locked.
    if (request.headers.get("sec-fetch-dest") === "empty" && request.nextUrl.pathname !== signIn) return "unknown";
    const check = await person.rpc("session_check");
    if (check.error) return check.status === 401 ? "ended" : "unknown";
    if (!check.data) return "ended";
    if (check.data.must_change_password) return "new password";
    return check.data.locked ? "locked" : "signed in";
  };
  const state = await within(3000, ask());
  // Nobody is signed out because the internet or the database had a bad moment. The cookies stay as they were.
  if (!state) return { state: "unknown", changed: [] };
  for (const { name, value } of changed) request.cookies.set(name, value);
  return { state, changed };
}

export const config = {
  matcher: [
    "/((?!api/|_next/|fixtures/|icon.svg).*)",
    // At the console's address nothing goes past the proxy, not even a file.
    { source: "/:path*", has: [{ type: "host", value: "product\\.admin\\.console\\..+" }] },
  ],
};
