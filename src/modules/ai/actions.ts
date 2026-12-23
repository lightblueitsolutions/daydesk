"use server";

import { headers } from "next/headers";
import { isDate } from "@/modules/activity/day";
import { change, type Changed } from "@/modules/settings/server";
import { allowPage } from "@/modules/sign-in/addresses";
import type { SaveResult } from "@/ui/form";
import { kinds, type Filter } from "./activity";
import { assistantPage, siteOrigin } from "./address";
import { getActivity, type ActivityPage } from "./data";
import { isId } from "./oauth";

const settings = "/set-mcp";
const gone = { not_found: { problem: "It has ended already. Reload the page." } };

export const switchMyAi = async (is_on: boolean): Promise<SaveResult> => change(assistantPage, "ai_switch", { is_on });

/** One assistant, or all of one's own. */
export const disconnect = async (connection?: string): Promise<SaveResult> =>
  change(assistantPage, "ai_disconnect", { connection: connection ?? null }, gone);

export const disconnectOne = async (connection: string): Promise<SaveResult> =>
  change(settings, "ai_disconnect", { connection }, gone);
export const disconnectEveryone = async (): Promise<SaveResult> =>
  change(settings, "ai_disconnect", { everyone: true });

export const allowRole = async (
  page: "/set-mcp" | "/set-roles",
  role_id: string,
  allowed: boolean,
): Promise<SaveResult> =>
  change(
    page,
    "role_ai_save",
    { role_id, allowed },
    {
      "invalid: super_admin": { problem: "The Super Admin role can't be changed." },
    },
  );

/** A page of what assistants did, with what was chosen above the list. */
export async function moreActivity(
  everyone: boolean,
  asked: Filter,
  page: number,
): Promise<ActivityPage | { problem: string }> {
  const filter: Filter = {
    show: kinds.find(([one]) => one === asked.show)?.[0] ?? "all",
    connection: isId(asked.connection) ? asked.connection : undefined,
    from: isDate(asked.from) ? asked.from : undefined,
    to: isDate(asked.to) ? asked.to : undefined,
  };
  try {
    return await getActivity(everyone, filter, Math.min(Math.max(1, Math.trunc(page) || 1), 100_000));
  } catch {
    return { problem: "Couldn't load this. Try again." };
  }
}

/** The person pressed Allow. The answer is where their browser goes next: back to the app, with a code. */
export async function allow(
  app: string,
  back: string,
  challenge: string,
  state: string | null,
): Promise<Changed<string>> {
  const made = await change<string | null>(
    allowPage,
    "ai_allow",
    { app_id: app, return_to: back, challenge },
    { too_many: { problem: "Too many tries. Try again in an hour." } },
    "Couldn't connect. Try again.",
  );
  if (!made.ok) return made;
  if (!made.answer) return { ok: false, problem: "Your AI access was switched off meanwhile. Reload the page." };
  const to = new URL(back);
  to.searchParams.set("code", made.answer);
  if (state !== null) to.searchParams.set("state", state);
  to.searchParams.set("iss", siteOrigin(await headers()));
  return { ok: true, answer: to.href };
}
