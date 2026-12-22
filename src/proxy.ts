import { createServerClient } from "@supabase/ssr";
import { isAuthApiError } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { cookieDomain, cookieOptions, signInCookie } from "@/lib/database/cookie";
import { databaseUrl, publishableKey } from "@/lib/database/keys";
import { signInFetch } from "@/lib/database/sign-in-fetch";
import { addressIn, askedPageHeader, hostIn } from "@/lib/database/visitor";
import { within } from "@/lib/within";
import { firstPage, isAppPage, isStep, landing, signInPage, stepPage, steps } from "@/modules/sign-in/addresses";

const signIn = "/sign-in";

/** Stands before every page: it renews the sign-in, and sends a person where they have to go first. */
export async function proxy(request: NextRequest) {
  const { pathname, search, searchParams } = request.nextUrl;
  const behindSignIn = pathname === "/" || isStep(pathname) || isAppPage(pathname);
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
    if (pathname === signIn || pathname === "/") return go(landing(searchParams.get("next")));
    return pathname === steps.newPassword ? go(firstPage) : goOn();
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

type State = "ended" | "signed in" | "unknown";
type Step = (typeof steps)[keyof typeof steps];
type Session = { state: State; owes?: Step };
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
    if (request.headers.get("sec-fetch-dest") === "empty") return { state: "unknown" };
    const check = await person.rpc("session_check");
    if (check.error) return { state: check.status === 401 ? "ended" : "unknown" };
    if (!check.data) return { state: "ended" };
    const { must_change_password, second_step } = check.data;
    const step = second_step === "code" ? steps.code : second_step ? steps.setUp : undefined;
    return { state: "signed in", owes: must_change_password ? steps.newPassword : step };
  };
  const session = await within(3000, ask());
  // Nobody is signed out because the internet or the database had a bad moment. The cookies stay as they were.
  if (!session) return { state: "unknown", changed: [] };
  for (const { name, value } of changed) request.cookies.set(name, value);
  return { ...session, changed };
}

export const config = {
  matcher: ["/((?!api/|_next/|fixtures/|icon.svg).*)"],
};
