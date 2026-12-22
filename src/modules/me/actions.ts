"use server";

import * as Sentry from "@sentry/nextjs";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { asPerson, run, sessionEnded } from "@/lib/database/clients";
import { signInPage } from "@/modules/sign-in/addresses";
import { usernameProblem } from "@/modules/sign-in/words";
import type { FormAnswer } from "@/ui/form";

export async function changeUsername(_last: FormAnswer, form: FormData): Promise<FormAnswer> {
  const wanted = String(form.get("username") ?? "").trim();
  const typed = { username: wanted };
  const problem = usernameProblem(wanted);
  const wrong = (username: string) => ({ fields: { username }, typed });
  if (problem) return wrong(problem);
  try {
    const refused = await run<string | null>(await asPerson(), "username_change", { wanted });
    if (refused === "duplicate") return wrong("This username is already used in DayDesk.");
    if (refused === "too_many_tries") return wrong("Too many tries. Try again in an hour.");
    if (refused) return wrong("Choose another username.");
    refresh();
    return { done: "Username changed" };
  } catch (error) {
    if (sessionEnded(error)) redirect(signInPage({ say: "ended", next: "/me-profile" }));
    Sentry.captureException(error);
    return wrong("Couldn't save. Try again.");
  }
}
