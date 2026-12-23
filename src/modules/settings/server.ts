import "server-only";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { asPerson, DatabaseRefusal, run, sessionEnded } from "@/lib/database/clients";
import { getMe } from "@/modules/me/data";
import { firstPage } from "@/modules/sign-in/addresses";
import { failed, wayBack } from "@/modules/sign-in/server";
import type { SaveResult } from "@/ui/form";
import { settingsFor, settingsHome } from "./pages";

/** Who opened a Settings page. Someone who may not see it goes to the pages they may. */
export async function openSettings(address: string) {
  const me = await getMe();
  const open = settingsFor(me.rights);
  if (!open.length) redirect(firstPage);
  if (address !== settingsHome && !open.some((group) => group.pages.some((page) => page.href === address)))
    redirect(settingsHome);
  return { ...me, may: (right: string) => me.rights.includes(right) };
}

type Refusal = Omit<Extract<SaveResult, { ok: false }>, "ok">;

/** What the database answered to a change, or what to tell the person. */
export type Changed<T> = { ok: true; answer: T } | Extract<SaveResult, { ok: false }>;

/** Changes something as the person who is signed in. `refusals` holds the words for each reason to say no. */
export async function change<T = unknown>(
  address: string,
  name: string,
  values: Record<string, unknown>,
  refusals: Record<string, Refusal> = {},
  problem = "Couldn't save. Try again.",
  seconds?: number,
): Promise<Changed<T>> {
  try {
    const answer = await run<T>(await asPerson(), name, values, seconds);
    refresh();
    return { ok: true, answer };
  } catch (error) {
    if (sessionEnded(error)) redirect(await wayBack(address));
    const known: Record<string, Refusal> = { not_found: gone, ...refusals };
    const refusal = error instanceof DatabaseRefusal && (known[`${error.code}: ${error.detail}`] ?? known[error.code]);
    if (refusal) return { ok: false, ...refusal };
    return { ok: false, problem: failed(error, problem).problem };
  }
}

/** For everything here that has a name. */
export const badName = { "invalid: name": { fields: { name: "Enter a name of 2 to 120 letters." } } };

const gone: Refusal = { problem: "Someone else has removed this. Reload the page." };
