"use server";

import * as Sentry from "@sentry/nextjs";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { asPerson, run, sessionEnded } from "@/lib/database/clients";
import { wayBack } from "@/modules/sign-in/server";
import type { FormAnswer } from "@/ui/form";

const devices = (number: number) =>
  number === 0 ? "No other device was signed in" : `${number} ${number === 1 ? "device" : "devices"} signed out`;

async function end(page: string, work: () => Promise<number>): Promise<FormAnswer> {
  try {
    const ended = await work();
    refresh();
    return { done: devices(ended) };
  } catch (error) {
    if (sessionEnded(error)) redirect(await wayBack(page));
    Sentry.captureException(error);
    return { problem: "Couldn't sign them out. Try again." };
  }
}

export const endMyOthers = async (): Promise<FormAnswer> =>
  end("/me-profile", async () => run<number>(await asPerson(), "sessions_end_mine"));

export async function endTicked(_last: FormAnswer, typed: FormData): Promise<FormAnswer> {
  const ids = typed.getAll("session").map(String);
  if (!ids.length) return { problem: "Tick the devices to sign out first." };
  return end("/set-security", async () => run<number>(await asPerson(), "sessions_end_others", { ids }));
}
