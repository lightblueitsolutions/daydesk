import type { Email } from "@/lib/email";

export type CodePurpose = "sign_in" | "reset";

/** For someone who joins a company that already has DayDesk. It says at once what DayDesk is. */
export const invitationEmail = (to: Email["to"], company: string, link: string): Email => ({
  to,
  subject: `${company}: your DayDesk invitation`,
  text: [
    `Hello ${to.name},`,
    `${company} uses DayDesk for work and for monitoring its PCs. Open this link to choose your username and password:`,
    link,
    "The link works once, for 7 days. Never give it to anyone.",
    "If your PC is monitored, a notice on it tells you so, and what is recorded.",
    "DayDesk",
  ].join("\n\n"),
});

/** The only code that is meant to be passed on: the Super Admin who changes the address types it in. */
export const newAddressEmail = (to: Email["to"], by: string, company: string, code: string): Email => ({
  to,
  subject: `DayDesk: the code for this new email address is ${code}`,
  text: [
    `Hello ${to.name},`,
    `${by} of ${company} is making this address the one you sign in to DayDesk with. Tell them this code: ${code}. It works once, for 10 minutes.`,
    "If you don't know them, ignore this email. Nothing changes without the code.",
    "DayDesk",
  ].join("\n\n"),
});

/** To the address that was replaced, whose reader may know nothing of it. */
export const oldAddressEmail = (to: Email["to"], by: string, company: string): Email => ({
  to,
  subject: "Your DayDesk email address was changed",
  text: [
    `Hello ${to.name},`,
    `${by} of ${company} changed the address you sign in to DayDesk with. This one no longer works.`,
    "If you didn't ask for this, tell your company's Super Admin at once.",
    "DayDesk",
  ].join("\n\n"),
});

export const twoFactorResetEmail = (to: Email["to"], by: string): Email => ({
  to,
  subject: "Your DayDesk two-factor was reset",
  text: [
    `Hello ${to.name},`,
    `${by} reset your two-factor sign-in, and you are signed out everywhere. Sign in with your password. DayDesk asks you to set two-factor up again if your role needs it.`,
    "If you didn't ask for this, tell your company's Super Admin at once.",
    "DayDesk",
  ].join("\n\n"),
});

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

/** Unlike any other code, this one is meant to be passed on. */
export const uninstallCodeEmail = (to: Email["to"], pc: string, company: string, code: string): Email => ({
  to,
  subject: `DayDesk: your uninstall code is ${code}`,
  text: [
    `Hello ${to.name},`,
    `Someone at ${pc} of ${company} wants to remove DayDesk from that PC, and typed your User ID.`,
    `If you agree, tell them this code, or enter it yourself under Monitor, Uninstall requests: ${code}. It works once, for 10 minutes.`,
    "If you don't agree, do nothing. DayDesk then stays on that PC.",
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
