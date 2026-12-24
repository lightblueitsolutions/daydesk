import { createServerClient } from "@supabase/ssr";
import { isAuthApiError } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { cookieDomain, cookieOptions, signInCookie } from "@/lib/database/cookie";
import { databaseUrl, publishableKey } from "@/lib/database/keys";
import { signInFetch } from "@/lib/database/sign-in-fetch";
import { addressIn, askedPageHeader, hostIn } from "@/lib/database/visitor";
import { within } from "@/lib/within";
import { isConsoleHost } from "@/modules/console/host";
import {
  firstPage,
  isAppPage,
  isStep,
  landing,
  lastSiteCookie,
  signInPage,
  startsAt,
  stepPage,
  steps,
} from "@/modules/sign-in/addresses";

const signIn = "/sign-in";
const lockedPage = "/locked";

/** Stands before every page: it renews the sign-in, and sends a person where they have to go first. */
export async function proxy(request: NextRequest) {
  const { pathname, search, searchParams } = request.nextUrl;
  // DayDesk's own console has its own address, sign-in and pages. Neither side opens anything of the other.
  if (isConsoleHost(request.headers)) return toConsole(request);
  if (/^\/console(\/|$)/i.test(pathname)) return new NextResponse("Not found", { status: 404 });

  const behindSignIn = ["/", lockedPage].includes(pathname) || isStep(pathname) || isAppPage(pathname);
  // Saving renews the sign-in and checks the session itself. Unknown addresses go on to "Page not found".
  if (request.method !== "GET" || !(behindSignIn || pathname === signIn)) return NextResponse.next();

  const go = (to: string) => NextResponse.redirect(new URL(to, request.nextUrl));
  const asked = isAppPage(pathname) ? pathname + search : "/";
  // From one step to the next, the page a person wanted first goes with them.
  const wanted = isStep(pathname) ? (searchParams.get("next") ?? "/") : asked;
  const ours = request.cookies.getAll().filter(({ name }) => name.startsWith(signInCookie));
  if (!ours.length) return behindSignIn ? go(signInPage({ next: wanted })) : NextResponse.next();

  const session = await checkSession(request);
  const goOn = () => {
    const headers = new Headers(request.headers);
    headers.set(askedPageHeader, asked);
    return NextResponse.next({ request: { headers } });
  };
  const answer = () => {
    if (session.state === "ended") return behindSignIn ? go(signInPage({ next: wanted, say: "ended" })) : goOn();
    if (session.state === "unknown") return pathname === "/" ? go(firstPage) : goOn();
    if (session.owes) return pathname === session.owes ? goOn() : go(stepPage(session.owes, { next: wanted }));
    if (session.state === "locked") return pathname === lockedPage ? goOn() : go(lockedPage);
    if (session.start) return go(session.start);
    if (pathname === signIn || pathname === "/") return go(landing(searchParams.get("next")));
    return pathname === steps.newPassword || pathname === lockedPage ? go(firstPage) : goOn();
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

type State = "ended" | "locked" | "signed in" | "unknown";
type Step = (typeof steps)[keyof typeof steps];
type Session = { state: State; owes?: Step; start?: string };
type Changed = { name: string; value: string; options: object }[];

/** Asks the database on each full page load. Moving between pages only renews the sign-in: every read checks it anyway. */
async function checkSession(request: NextRequest): Promise<Session & { changed: Changed }> {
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
  const ask = async (): Promise<Session | undefined> => {
    const { data, error } = await person.auth.getSession();
    if (error && !(isAuthApiError(error) && error.status < 500 && error.status !== 429)) return undefined;
    if (!data.session) return { state: "ended" };
    // A person who was just turned away comes to the sign-in page. Only the check knows if the company was locked.
    const moving = request.headers.get("sec-fetch-dest") === "empty";
    if (moving && request.nextUrl.pathname !== signIn) return { state: "unknown" };
    const check = await person.rpc("session_check");
    if (check.error) return { state: check.status === 401 ? "ended" : "unknown" };
    if (!check.data) return { state: "ended" };
    const { must_change_password, second_step, locked } = check.data;
    const step = second_step === "code" ? steps.code : second_step ? steps.setUp : undefined;
    const owes = must_change_password ? steps.newPassword : step;
    if (locked || owes || request.nextUrl.pathname !== firstPage)
      return { state: locked ? "locked" : "signed in", owes };
    // Answered here, because a page that has begun can't send on a browser whose scripts haven't loaded.
    const start = await startsAt(
      async (name) => {
        const { data, error } = await person.rpc(name);
        if (error) throw error;
        return data;
      },
      hostIn(request.headers),
      request.cookies.get(lastSiteCookie)?.value,
    ).catch(() => undefined);
    return { state: "signed in", start };
  };
  const session = await within(3000, ask());
  // Nobody is signed out because the internet or the database had a bad moment. The cookies stay as they were.
  if (!session) return { state: "unknown", changed: [] };
  for (const { name, value } of changed) request.cookies.set(name, value);
  return { ...session, changed };
}

export const config = {
  matcher: [
    "/((?!api/|_next/|fixtures/|icon.svg).*)",
    // At the console's address nothing goes past the proxy, not even a file.
    { source: "/:path*", has: [{ type: "host", value: "product\\.admin\\.console\\..+" }] },
  ],
};
