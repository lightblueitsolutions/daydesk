"use server";

import * as Sentry from "@sentry/nextjs";
import { refresh } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { asPerson, run } from "@/lib/database/clients";
import { mayBePushedTo } from "@/modules/messages/push";
import { change } from "@/modules/settings/server";
import type { SaveResult } from "@/ui/form";
import { browserMark, markBrowser } from "./browser-mark";

/** The browser that this comes from takes messages for whoever is signed in. */
export async function allowPush(address: { endpoint: string; public_key: string; secret: string }) {
  const { endpoint, public_key, secret } = address;
  if (![endpoint, public_key, secret].every((part) => typeof part === "string") || !mayBePushedTo(endpoint))
    return false;
  return saved(async () =>
    run(await asPerson(), "push_allow", { endpoint, public_key, secret, browser: await markBrowser() }),
  );
}

export async function removePush() {
  const browser = await browserMark();
  return !browser || saved(async () => run(await asPerson(), "push_remove", { browser }));
}

async function saved(work: () => Promise<unknown>) {
  try {
    await work();
    refresh();
    return true;
  } catch (error) {
    unstable_rethrow(error);
    Sentry.captureException(error);
    return false;
  }
}

/** Emails that a person takes or leaves: about their tasks, and the summary of the day before. */
export const saveMyChoice = async (choice: "tasks" | "summary", is_on: boolean): Promise<SaveResult> =>
  change("/me-profile", "notification_save", { choice, is_on });
