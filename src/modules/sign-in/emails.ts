import type { Email } from "@/lib/email";

export type CodePurpose = "sign_in" | "reset";

export const codeEmail = (to: Email["to"], purpose: CodePurpose, code: string): Email => ({
  to,
  subject: `DayDesk: your ${purpose === "sign_in" ? "sign-in" : "reset"} code is ${code}`,
  text: [
    `Hello ${to.name},`,
    `Your code is ${code}. It works once, for 10 minutes. Never give it to anyone.`,
    "If you didn't ask for it, you can ignore this email.",
    "DayDesk",
  ].join("\n\n"),
});

export const wrongPasswordsEmail = (to: Email["to"], person: string): Email => ({
  to,
  subject: `Wrong password 3 times: ${person}`,
  text: [
    `Hello ${to.name},`,
    `Someone typed a wrong password for ${person} 3 times. The next try has to wait 15 minutes.`,
    `If it wasn't ${person}, ask them to choose a new password with "Forgot password?" on the sign-in page.`,
    "DayDesk",
  ].join("\n\n"),
});
