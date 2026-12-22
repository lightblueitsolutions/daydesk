import type { Email } from "@/lib/email";

export type CodePurpose = "sign_in" | "reset";

const codeNames = { sign_in: "sign-in", reset: "reset", two_factor: "two-factor" };

export const codeEmail = (to: Email["to"], purpose: keyof typeof codeNames, code: string): Email => ({
  to,
  subject: `DayDesk: your ${codeNames[purpose]} code is ${code}`,
  text: [
    `Hello ${to.name},`,
    `Your code is ${code}. It works once, for 10 minutes. Never give it to anyone.`,
    "If you didn't ask for it, you can ignore this email.",
    "DayDesk",
  ].join("\n\n"),
});

/** The same words for both people, because each may forget what they agreed to. */
export const handoverEmail = (to: Email["to"], from: string, next: string, code: string): Email => ({
  to,
  subject: `DayDesk: your Super Admin hand-over code is ${code}`,
  text: [
    `Hello ${to.name},`,
    `${from} is handing Super Admin over to ${next}. Your code is ${code}. It works for 24 hours. Never give it to anyone.`,
    'Sign in to DayDesk and press "Enter your code" at the top of the page. Nothing changes until both of you have done it.',
    'If this is a surprise, open the same page and press "Cancel the hand-over".',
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

export const backupCodeEmail = (to: Email["to"], left: number): Email => ({
  to,
  subject: "A backup code opened your DayDesk account",
  text: [
    `Hello ${to.name},`,
    `Someone signed in as you with one of your backup codes. You have ${left} left.`,
    "If it wasn't you, change your password now and ask DayDesk support for help.",
    "DayDesk",
  ].join("\n\n"),
});

export const handedOverEmail = (to: Email["to"], from: string, next: string): Email => ({
  to,
  subject: "Super Admin was handed over",
  text: [
    `Hello ${to.name},`,
    `${next} is the Super Admin now, in place of ${from}. Both of them confirmed it with a code.`,
    "If this is a surprise, tell DayDesk support at once.",
    "DayDesk",
  ].join("\n\n"),
});
