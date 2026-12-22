import type { Email } from "@/lib/email";

export type Told = Email["to"];

export const signInCodeEmail = (to: Told, code: string): Email => ({
  to,
  subject: `Admin console sign-in code: ${code}`,
  text: [
    `Hello ${to.name},`,
    `Your code is ${code}. It works once, for 10 minutes. Never give it to anyone.`,
    "If you aren't signing in now, someone knows your password and your authenticator code. Tell the other Product Admins at once.",
  ].join("\n\n"),
});

export const lockedEmail = (to: Told): Email => ({
  to,
  subject: "Admin console: sign-in locked",
  text: [
    `Hello ${to.name},`,
    "Someone gave wrong sign-in details 5 times in 10 minutes. That account or internet address has to wait 30 minutes.",
    "The console's Activity page shows when it happened. If it wasn't one of you, watch for more of these emails.",
  ].join("\n\n"),
});

export const backupCodeEmail = (to: Told): Email => ({
  to,
  subject: "Admin console: a backup code was used",
  text: [
    `Hello ${to.name},`,
    "One of your backup codes was just used in place of your authenticator app.",
    "If it wasn't you, tell the other Product Admins at once.",
  ].join("\n\n"),
});

export const invitationEmail = (to: Told, company: string, link: string): Email => ({
  to,
  subject: `${company}: your DayDesk invitation`,
  text: [
    `Hello ${to.name},`,
    `${company} now has DayDesk, and you are its Super Admin. Open this link to choose your username and password:`,
    link,
    "The link works once, for 7 days. Never give it to anyone.",
    "DayDesk",
  ].join("\n\n"),
});
