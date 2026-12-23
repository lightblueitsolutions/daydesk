import type { Email } from "@/lib/email";

// Emails that a company can't reword, because they are about who may open DayDesk at all. The others are in src/modules/messages/events.ts.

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
