import "server-only";

import type { NextRequest } from "next/server";
import { bannersPage, changeBanners } from "./banners";
import { changeCustomer, createCustomer, customerPage, customersPage, newCustomerPage } from "./customers";
import { isConsoleHost } from "./host";
import { notFound, plain } from "./page";
import {
  activityPage,
  backupCodesPage,
  makeBackupCodes,
  pricesPage,
  savePrices,
  signedIn,
  unread,
  usagePage,
  type SignedIn,
} from "./pages";
import { decideSeats, seatRequestsPage } from "./seats";
import { setUp, setUpPage } from "./set-up";
import {
  authenticatorPage,
  emailCodePage,
  sendNewCode,
  signIn,
  signInPage,
  signOut,
  useAuthenticator,
  useEmailCode,
} from "./sign-in";
import { supportPage } from "./support";
import { changeUpdate, updatesPage } from "./updates";
import { report, visitOf, type Visit } from "./visit";

type Answer<V> = (visit: V) => Response | Promise<Response>;

/** Pages for someone who hasn't signed in yet. A star stands for one part of the address. */
const outside: Record<string, Answer<Visit>> = {
  "GET /sign-in": signInPage,
  "POST /sign-in": signIn,
  "GET /sign-in/authenticator": (visit) => authenticatorPage(visit),
  "POST /sign-in/authenticator": useAuthenticator,
  "GET /sign-in/email-code": (visit) => emailCodePage(visit),
  "POST /sign-in/email-code": useEmailCode,
  "POST /sign-in/new-code": sendNewCode,
  "POST /sign-out": signOut,
  "GET /set-up/*": setUpPage,
  "POST /set-up/*": setUp,
};

/** Everything else is for a signed-in Product Admin only. Each has the name it goes by when it can't be read. */
const inside: Record<string, [string, Answer<SignedIn>]> = {
  "GET /": ["Customers", customersPage],
  "GET /customers/new": ["The form", (visit) => newCustomerPage(visit)],
  "POST /customers/new": ["Create a customer", createCustomer],
  "GET /customers/*": ["Customer", (visit) => customerPage(visit)],
  "POST /customers/*": ["Customer", changeCustomer],
  "GET /seat-requests": ["Seat requests", (visit) => seatRequestsPage(visit)],
  "POST /seat-requests": ["Seat requests", decideSeats],
  "GET /usage": ["Usage", usagePage],
  "GET /prices": ["Prices", (visit) => pricesPage(visit)],
  "POST /prices": ["Prices", savePrices],
  "GET /banners": ["Banners", (visit) => bannersPage(visit)],
  "POST /banners": ["Banners", changeBanners],
  "GET /program-updates": ["Program updates", (visit) => updatesPage(visit)],
  "POST /program-updates": ["Program updates", changeUpdate],
  "GET /support-access": ["Support access", supportPage],
  "GET /activity": ["Activity", activityPage],
  "GET /backup-codes": ["Backup codes", (visit) => backupCodesPage(visit)],
  "POST /backup-codes": ["Backup codes", makeBackupCodes],
};

/** Answers every request to the console's address. */
export async function openConsole(request: NextRequest, path: string[]): Promise<Response> {
  try {
    return await answerTo(request, path);
  } catch (error) {
    report(error);
    return plain(500, "Something went wrong. Try again.");
  }
}

/** The proxy leads requests here, and this checks the address again. */
async function answerTo(request: NextRequest, path: string[]): Promise<Response> {
  if (!isConsoleHost(request.headers)) return notFound();
  const method = request.method === "POST" ? "POST" : "GET";
  // Browsers say where a form was sent from. Only the console's own pages may send one.
  if (method === "POST" && request.headers.get("sec-fetch-site") !== "same-origin")
    return plain(403, "This form wasn't sent from the console. Open the page again.");
  const exact = `${method} /${path.join("/")}`;
  const names = [exact, path.length === 2 ? `${method} /${path[0]}/*` : exact];

  const open = names.map((name) => Object.hasOwn(outside, name) && outside[name]).find(Boolean);
  if (open) return await open(await visitOf(request, path));
  const page = names.map((name) => Object.hasOwn(inside, name) && inside[name]).find(Boolean);
  if (!page) return notFound();
  const visit = await signedIn(await visitOf(request, path));
  if (visit instanceof Response) return visit;
  const [title, answer] = page;
  try {
    return await answer(visit);
  } catch (error) {
    return unread(visit, title, error);
  }
}
