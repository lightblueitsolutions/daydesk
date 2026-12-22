"use server";

import * as Sentry from "@sentry/nextjs";
import { refresh } from "next/cache";
import { asPerson, refusedWith, run } from "@/lib/database/clients";
import { usernameProblem } from "@/modules/sign-in/words";
import type { FormAnswer } from "@/ui/form";

export async function changeUsername(_last: FormAnswer, form: FormData): Promise<FormAnswer> {
  const wanted = String(form.get("username") ?? "").trim();
  const typed = { username: wanted };
  const problem = usernameProblem(wanted);
  if (problem) return { fields: { username: problem }, typed };
  try {
    await run(await asPerson(), "username_change", { wanted });
    refresh();
    return { done: "Username changed" };
  } catch (error) {
    if (refusedWith(error, "duplicate"))
      return { fields: { username: "This username is already used in DayDesk." }, typed };
    Sentry.captureException(error);
    return { fields: { username: "Couldn't save. Try again." }, typed };
  }
}
