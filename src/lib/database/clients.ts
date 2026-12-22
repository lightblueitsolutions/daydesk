import "server-only";

import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { cookieOptions } from "./cookie";
import { databaseUrl, publishableKey, serverKey } from "./keys";
import { siteHost } from "./visitor";

/** Asks the database as the person who is signed in. The database's own rules decide what comes back. */
export async function asPerson() {
  // Only for a real request: getting a page ready ahead of time has no person to ask for.
  await connection();
  const jar = await cookies();
  return createServerClient(databaseUrl(), publishableKey(), {
    cookieOptions: cookieOptions(await siteHost()),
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

type Caller = Pick<ReturnType<typeof asServer>, "rpc">;

/** Runs a database function. A refusal arrives as a DatabaseRefusal whose code says why. */
export async function run<T>(caller: Caller, name: string, values: Record<string, unknown> = {}): Promise<T> {
  const { data, error, status } = await caller.rpc(name, values);
  if (error) throw new DatabaseRefusal(error.message, name, status);
  return data as T;
}

export class DatabaseRefusal extends Error {
  constructor(
    readonly code: string,
    called: string,
    /** 0 when the database couldn't be reached. */
    readonly status: number,
  ) {
    super(`${called}: ${code}`);
    this.name = "DatabaseRefusal";
  }
}

export const refusedWith = (error: unknown, code: string) => error instanceof DatabaseRefusal && error.code === code;
