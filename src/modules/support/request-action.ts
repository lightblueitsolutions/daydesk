"use server";

import { headers } from "next/headers";
import { asPerson, run, sessionEnded } from "@/lib/database/clients";
import { isMadeUp } from "@/lib/email";
import { getMe } from "@/modules/me/data";
import { sendNow } from "@/modules/messages/send";
import { deviceFrom } from "@/modules/sign-in/device";
import { failed, wayBack, words } from "@/modules/sign-in/server";
import type { FormAnswer } from "@/ui/form";
import { mistakesIn, supportEmail, supportPage } from "./request";

export type RequestAnswer = FormAnswer & {
  /** It left. */
  sent?: boolean;
  /** DayDesk's own address, for when the page can't send it. */
  writeTo?: string;
  /** Where the session, which has ended, begins again. */
  signIn?: string;
};

const refusals: Record<string, string> = {
  too_many_tries:
    "You've tried 10 times in a day, and that is the most. Your words are still here: send them tomorrow.",
  day_is_full: "DayDesk can't send more requests today. Your words are still here.",
};

/** Sends what the person wrote to DayDesk's help desk. Who they are comes from their sign-in, never from the form. */
export async function sendRequest(_last: RequestAnswer, form: FormData): Promise<RequestAnswer> {
  const typed = { subject: words(form, "subject"), content: words(form, "content").replaceAll("\r\n", "\n") };
  const fields = mistakesIn(typed);
  if (fields) return { fields, typed };
  let writeTo: string | undefined;
  try {
    // This one refuses when the session has ended. The next would leave the page, and what was typed.
    const { to, refused } = await run<{ to: string; refused: string | null }>(await asPerson(), "support_ask");
    writeTo = to;
    if (refused) return { problem: refusals[refused], writeTo, typed };
    const me = await getMe();
    if (isMadeUp(me.email))
      return {
        problem: "This account has a made-up email address, so an answer couldn't reach you.",
        writeTo,
        typed,
      };
    const from = deviceFrom((await headers()).get("user-agent") ?? "");
    await sendNow({ to: { email: to, name: "DayDesk support" }, ...supportEmail(me, from, typed) });
    return { sent: true, done: "Sent. The answer comes to your email inbox" };
  } catch (error) {
    if (sessionEnded(error))
      return {
        problem: "You're signed out. Copy your words, then sign in again.",
        signIn: await wayBack(supportPage).catch(() => "/sign-in"),
        typed,
      };
    return { ...failed(error, "Couldn't send it. Your words are still here. Try again.", typed), writeTo };
  }
}
