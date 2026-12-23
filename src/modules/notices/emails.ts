import type { Email } from "@/lib/email";
import { money } from "@/lib/formats";

type Asked = { number: string; pc_seats: number; work_seats: number };
type Late = { number: string; amount: number; currency: string; overdue_days: number; days_left: number };

type UninstallTried = { pc: string; approver: string; sent_to: string | null; offline: string | null };

/** What the database notes for each email that it asks for. */
type Facts = {
  seat_waiting: { pc: string };
  seats_requested: Asked & { company: string };
  seats_approved: Asked;
  seats_declined: Asked;
  invoice_reminder: Late;
  account_locked: Late;
  rollout_stopped: { version: string; bad: number; given: number };
  uninstall_tried: UninstallTried;
};

/** An email that waits in the database. `company` is empty for a Product Admin. */
export type Queued = {
  id: string;
  event: keyof Facts;
  email: string;
  name: string;
  company: string | null;
  facts: Record<string, unknown>;
};

const many = (number: number, one: string) => `${number} ${one}${number === 1 ? "" : "s"}`;
const seats = ({ pc_seats, work_seats }: Asked, kind = "") =>
  [
    pc_seats > 0 && many(pc_seats, `${kind}PC seat`),
    work_seats > 0 && many(work_seats, `${pc_seats > 0 ? "" : kind}Work seat`),
  ]
    .filter(Boolean)
    .join(" and ");
const invoice = ({ number, amount, currency, overdue_days }: Late) =>
  `Invoice ${number} for ${money(amount, currency)} is ${many(overdue_days, "day")} overdue`;
const payBy = ({ days_left }: Late) => (days_left > 0 ? `within ${many(days_left, "day")}` : "today");

const words: { [Event in keyof Facts]: (facts: Facts[Event], company: string) => [subject: string, ...string[]] } = {
  seat_waiting: ({ pc }, company) => [
    `${pc} is waiting for a seat`,
    `All the PC seats that ${company} pays for are in use, so ${pc} records nothing until a seat is free.`,
    "To add seats, open Settings, then Subscription, and press Request seats.",
  ],
  seats_requested: (asked) => [
    `${asked.company} asks for more seats: ${asked.number}`,
    `${asked.company} asks for ${seats(asked)}.`,
    "Approve or decline it in the console, under Seat requests.",
  ],
  seats_approved: (asked) => [
    `Your seat request ${asked.number} is approved`,
    `You have ${seats(asked, "more ")} from now. The invoice comes separately.`,
  ],
  seats_declined: (asked) => [
    `Your seat request ${asked.number} was declined`,
    `Your request for ${seats(asked)} was declined, so nothing changed.`,
    "If you didn't expect this, contact DayDesk support.",
  ],
  invoice_reminder: (late) => [
    `Your DayDesk invoice ${late.number} is ${many(late.overdue_days, "day")} overdue`,
    `${invoice(late)}.`,
    `Pay ${payBy(late)} to avoid a lock. Everything works until then.`,
    "If you have already paid, send the payment reference to DayDesk support.",
  ],
  account_locked: (late, company) => [
    `DayDesk is locked for ${company}`,
    // words-ok: the same sentence as on the page of a locked company
    `${invoice(late)}, so nobody at ${company} can open DayDesk now. Your tasks and data are safe.`,
    "Paying unlocks at once. If you have already paid, send the payment reference to DayDesk support.",
  ],
  rollout_stopped: ({ version, bad, given }) => [
    `Update ${version} was stopped`,
    `${bad} of the ${given} PCs that were given version ${version} stopped or went silent. No other PC gets it.`,
    "Open Program updates in the console.",
  ],
  uninstall_tried: ({ pc, approver, sent_to, offline }, company) => [
    `Someone tried to remove DayDesk from ${pc}`,
    `Someone at ${pc} of ${company} tried to remove DayDesk${approver ? `, with the approver's User ID ${approver}` : ""}.`,
    sent_to
      ? `It stays on that PC unless ${sent_to} approves with a code from their own email.`
      : offline
        ? "The PC was offline at that time, so it wasn't approved."
        : "It wasn't approved.",
    "Every attempt is listed under Monitor, Uninstall requests.",
  ],
};

export function queuedEmail({ event, email, name, company, facts }: Queued): Email {
  const write = words[event] as (facts: Queued["facts"], company: string) => [string, ...string[]];
  const [subject, ...paragraphs] = write(facts, company ?? "");
  return { to: { email, name }, subject, text: [`Hello ${name},`, ...paragraphs, "DayDesk"].join("\n\n") };
}
