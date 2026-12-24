import "server-only";

import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { cookieOptions } from "./cookie";
import { databaseUrl, publishableKey, serverKey } from "./keys";
import { within } from "../within";
import { inItsNames } from "./names";
import { signInFetch } from "./sign-in-fetch";
import { siteHost, visitorAddress } from "./visitor";

/** Asks the database as the person who is signed in. The database's own rules decide what comes back. */
export async function asPerson() {
  // Only for a real request: getting a page ready ahead of time has no person to ask for.
  await connection();
  const jar = await cookies();
  return createServerClient(databaseUrl(), publishableKey(), {
    cookieOptions: cookieOptions(await siteHost()),
    global: { fetch: signInFetch(await visitorAddress()) },
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (changed) => {
        try {
          for (const { name, value, options } of changed) jar.set(name, value, options);
        } catch {
          // A page can't set cookies. The proxy has already renewed them.
        }
      },
    },
  });
}

/** Asks the database as DayDesk's server, which may only run the functions opened to it by name. */
export function asServer() {
  return createClient(databaseUrl(), serverKey() ?? publishableKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Asks the database as somebody without a sign-in, such as an AI assistant, which has a key of its own. */
export const asVisitor = () =>
  createClient(databaseUrl(), publishableKey(), { auth: { persistSession: false, autoRefreshToken: false } });

type Caller = Pick<ReturnType<typeof asServer>, "rpc">;

/** Runs a database function, for 10 seconds at most. A refusal arrives as a DatabaseRefusal whose code says why.
 * More `seconds` help only a function that has a longer statement_timeout of its own. */
export async function run<T>(
  caller: Caller,
  name: string,
  values: Record<string, unknown> = {},
  seconds = 10,
): Promise<T> {
  const asked = inItsNames(
    name,
    values,
    (its, all) => caller.rpc(its, all),
    ({ error }) => error?.code,
  );
  return answered<T>(
    asked.then(({ answer, own, refusal }) => ({
      ...answer,
      data: own(answer.data),
      error: answer.error && {
        message: refusal(answer.error.message),
        details: refusal(answer.error.details ?? "") || null,
      },
    })),
    name,
    seconds,
  );
}

type Answer = { data: unknown; error: { message: string; details?: string | null } | null; status: number };

/** Reads rows, for 10 seconds at most. The database leaves out what the person may not see. */
export const read = <T>(rows: PromiseLike<Answer>) => answered<T>(rows, "read");

async function answered<T>(question: PromiseLike<Answer>, name: string, seconds = 10) {
  const answer = await within(seconds * 1000, question);
  if (!answer) throw new DatabaseRefusal("no answer in time", name, 0);
  const { data, error, status } = answer;
  if (error) throw new DatabaseRefusal(error.message, name, status, error.details ?? undefined);
  return data as T;
}

export class DatabaseRefusal extends Error {
  constructor(
    readonly code: string,
    called: string,
    /** 0 when the database couldn't be reached. */
    readonly status: number,
    /** Which value was refused, when the function says so. */
    readonly detail?: string,
  ) {
    super(`${called}: ${code}`);
    this.name = "DatabaseRefusal";
  }
}

export const refusedWith = (error: unknown, code: string) => error instanceof DatabaseRefusal && error.code === code;

/** The session ended while the page was open. */
export const sessionEnded = (error: unknown) =>
  error instanceof DatabaseRefusal && (error.code === "forbidden" || error.status === 401);
