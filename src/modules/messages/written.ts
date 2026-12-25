import { dayOf, momentOf, timeOf } from "@/lib/dates";
import type { Email } from "@/lib/email";
import { count, day, duration, money } from "@/lib/formats";
import { alertText, nameOf, type AlertFacts } from "@/modules/alerts/alerts";
import { reportTitle } from "@/modules/reports/reports";
import { firedWords } from "@/modules/rules/rules";
import { siteAddress, siteOf } from "@/modules/sign-in/addresses";
import { ownWords, type OwnWord, type Words } from "@/modules/words/words";
import { weekWords } from "@/modules/work/reconcile";
import { minutesToHours } from "@/modules/work/work";
import { letter, messageEvents, ruleWording, type Channel, type Wording } from "./events";
import { payBy, seatWords, type LateInvoice, type Seats } from "./facts";
import { fill, type Values } from "./wording";

/** A message that waits in the database, as `messages_take` hands it out. */
export type Waiting = {
  id: string;
  channel: Exclude<Channel, "sms">;
  /** What the bell calls it. */
  event: string;
  /** The event of Template Master, or nothing for a message to DayDesk's own admins. */
  message: string | null;
  email: string | null;
  name: string | null;
  company: string | null;
  zone: string;
  words: OwnWord[];
  facts: Record<string, unknown>;
  link: string | null;
  at: string;
  /** The company's own words for it. */
  wording: Wording | null;
  browsers: Browser[] | null;
};
export type Browser = { id: string; endpoint: string; public_key: string; secret: string };

type AppAsked = { name: string; who?: string; device: string; note?: string };
type UninstallTried = { device: string; approver: string; sent_to: string | null; offline: string | null };

const invoice = ({ number, amount, currency, overdue_days }: LateInvoice) =>
  `Invoice ${number} for ${money(amount, currency)} is ${count(overdue_days, "day")} overdue`;
type Told = { company: string; words: Words; zone: string; today: string };

/** What each event's placeholders say. `facts` is what the database noted. */
type Teller = (facts: never, told: Told) => Values;
const tell = <Facts>(teller: (facts: Facts, told: Told) => Values) => teller as Teller;

const named = ({ code, title }: { code: string; title: string | null }) => [code, title].filter(Boolean).join(" ");

type RuleFired = AlertFacts & {
  display_name?: string;
  employee_id?: string;
  manager?: string;
  location?: string;
  area?: string;
};
const aboutRule = tell((fired: RuleFired, { words, zone }) => {
  const who = fired.who ?? "Someone";
  return {
    rule_name: nameOf(fired, words),
    employee_name: who,
    display_name: [fired.display_name ?? who, fired.employee_id].filter(Boolean).join(" · "),
    employee_id: fired.employee_id ?? "",
    manager_name: fired.manager ?? "",
    device_name: fired.device ?? "",
    location_name: fired.location ?? "",
    area_name: fired.area ?? "",
    what_happened: firedWords(fired),
    date: dayOf(fired.at, zone),
    time: timeOf(fired.at, zone),
  };
});

const values: Record<string, Teller> = {
  two_factor_required: tell(({ from }: { from: string }, { zone }) => ({ last_day: dayOf(from, zone) })),
  alert_raised: tell((alert: AlertFacts, { words, zone }) => ({
    alert_name: nameOf(alert, words),
    employee_name: alert.who ?? alert.device ?? "",
    device_name: alert.device ?? "",
    what_happened: alertText(alert, words),
    date: dayOf(alert.at, zone),
    time: timeOf(alert.at, zone),
  })),
  // Nobody writes why, so the message says what the alert was about.
  dispute_decided: tell((alert: AlertFacts & { state: "accepted" | "rejected" }, { words }) => ({
    alert_name: nameOf(alert, words),
    decision: alert.state,
    reply: `${alertText(alert, words)}.`,
  })),
  app_asked: tell((asked: AppAsked) => ({
    employee_name: asked.who ?? "Someone",
    device_name: asked.device,
    app_name: asked.name,
    note: asked.note ? `"${asked.note}"` : "",
  })),
  rule_fired: aboutRule,
  rule_reminder: aboutRule,
  alerts_digest: tell(({ count: all, alerts }: { count: number; alerts: AlertFacts[] }, { words, zone }) => ({
    alerts_count: count(all, "alert"),
    alert_list: [
      ...alerts.map((alert) =>
        [
          momentOf(alert.at, zone).replace(/ \d{4},/, ""),
          nameOf(alert, words),
          alert.who ?? alert.device,
          alertText(alert, words),
        ]
          .filter(Boolean)
          .join(" · "),
      ),
      ...(all > alerts.length ? [`and ${all - alerts.length} more`] : []),
    ].join("\n"),
  })),
  uninstall_tried: tell(({ device, approver, sent_to, offline }: UninstallTried, { company }) => ({
    device_name: device,
    what_happened: [
      `Someone at ${device} of ${company} tried to remove DayDesk${approver ? `, with the approver's User ID ${approver}` : ""}.`,
      sent_to
        ? `It stays on that device unless ${sent_to} approves with a code from their own email.`
        : offline
          ? "The device was offline at that time, so it wasn't approved."
          : "It wasn't approved.",
    ].join("\n\n"),
  })),
  day_summary: tell((sum: { day: string; people: number; worked_min: number; late: number; alerts: number }) => ({
    date: day(sum.day),
    people_count: `${sum.people}`,
    worked_time: duration(sum.worked_min),
    late_starts: count(sum.late, "late start"),
    alerts_count: count(sum.alerts, "alert"),
  })),
  seat_waiting: tell(({ device }: { device: string }) => ({ device_name: device })),
  seats_approved: tell((asked: Seats) => ({
    request_number: asked.number,
    decision: "is approved",
    what_happened: `You have ${seatWords(asked, "more ")} from now. The invoice comes separately.`,
  })),
  seats_declined: tell((asked: Seats) => ({
    request_number: asked.number,
    decision: "was declined",
    what_happened: `Your request for ${seatWords(asked)} was declined, so nothing changed. If you didn't expect this, contact DayDesk support.`,
  })),
  invoice_reminder: tell((late: LateInvoice) => ({
    invoice_number: late.number,
    summary: `Your DayDesk invoice ${late.number} is ${count(late.overdue_days, "day")} overdue`,
    what_happened: `${invoice(late)}.\n\nPay ${payBy(late)} to avoid a lock. Everything works until then.`,
  })),
  account_locked: tell((late: LateInvoice, { company }) => ({
    invoice_number: late.number,
    summary: `DayDesk is locked for ${company}`,
    // words-ok: the same sentence as on the page of a locked company
    what_happened: `${invoice(late)}, so nobody at ${company} can open DayDesk now. Your tasks and data are safe.\n\nPaying unlocks at once.`,
  })),
  export_ready: () => ({}),
  report_ready: tell(({ name }: { name: string }, { words }) => ({ report_name: reportTitle(name, words) })),
  task_assigned: tell((task: { code: string; title: string }) => ({ task_name: named(task) })),
  tasks_assigned: tell((some: { count: number; code: string; name: string }, { words }) => ({
    task_name: `${count(some.count, words.task.one, words.task.many)} in ${some.code} ${some.name}`,
  })),
  mentioned: tell((said: { code: string; by: string; words: string }) => ({
    task_name: said.code,
    employee_name: said.by,
    comment: said.words,
  })),
  task_due: tell((task: { code: string; title: string }) => ({ task_name: named(task) })),
  task_over_estimate: tell((task: { code: string; title: string | null; estimate_min: number }) => ({
    task_name: named(task),
    estimate: `${minutesToHours(task.estimate_min)}h`,
  })),
  over_budget: tell(
    (over: {
      code: string;
      name: string;
      budget_min: number | null;
      budget_amount: number;
      currency: string;
      percent?: number;
    }) => ({
      project_name: `${over.code} ${over.name}`,
      budget: `${over.percent ? `${over.percent}%` : "all"} of ${over.budget_min ? `${minutesToHours(over.budget_min)}h` : money(over.budget_amount, over.currency)}`,
    }),
  ),
  timesheet_waiting: tell(({ who, week }: { who: string; week: string }, { today }) => ({
    employee_name: who,
    week: weekWords(week, today),
  })),
  timesheet_decided: tell(({ state, week, note }: { state: string; week: string; note: string | null }, { today }) => ({
    week: weekWords(week, today),
    decision: state === "approved" ? "approved" : "rejected",
    note: note ? `"${note}"` : "",
  })),
};

const liveSite = /(^|\.)daydesk\.in$/;
/** The whole address of a page. On the live addresses Work and Monitor each have their own. */
export function linkTo(path: string, origin: string) {
  if (/^https?:/.test(path)) return path;
  const { hostname } = new URL(origin);
  return `${liveSite.test(hostname) ? siteAddress(siteOf(path) ?? "monitor", hostname) : origin}${path}`;
}

/** A company's words, or DayDesk's, with everything filled in. */
export function written(wording: Wording, values: Values): Wording {
  // Hello, without a name, to an address outside the company.
  const named = values.user_name ? wording.body : wording.body.replace(/ \{\{\s*user_name\s*\}\}/g, "");
  // Not every company gives its people an employee ID.
  const body = values.employee_id ? named : named.replace(/ \(\{\{\s*employee_id\s*\}\}\)/g, "");
  return { title: fill(wording.title, values).replace(/\s*[\r\n]+\s*/g, " "), body: fill(body, values) };
}

function write(waiting: Waiting, origin: string) {
  const words = ownWords(waiting.words);
  const { company, zone, at } = waiting;
  const teller = values[waiting.event];
  const standard =
    waiting.message === "rule.reminder"
      ? ruleWording.push_employee
      : waiting.message === "rule.fired"
        ? ruleWording[waiting.channel]
        : messageEvents(words).find(({ key }) => key === waiting.message)?.wording[waiting.channel];
  const wording = waiting.wording ?? standard;
  if (!teller || !wording) throw new Error(`No words for the message ${waiting.event}`);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(new Date(at));
  return written(wording, {
    user_name: waiting.name ?? "",
    company_name: company ?? "",
    link: linkTo(waiting.link ?? "/", origin),
    date: dayOf(at, zone),
    time: timeOf(at, zone),
    ...teller(waiting.facts as never, { company: company ?? "", words, zone, today }),
  });
}

export function emailFrom(waiting: Waiting, origin: string): Email {
  const { title, body } = write(waiting, origin);
  return { to: { email: waiting.email!, name: waiting.name ?? "" }, subject: title, text: body };
}

const cut = (text: string, most: number) => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text);

/** What a browser shows. Its service takes 4,096 bytes at most, and a screen shows less. */
export function pushFrom(waiting: Waiting, origin: string) {
  const { title, body } = write(waiting, origin);
  return { title: cut(title, 100), body: cut(body, 300), link: linkTo(waiting.link ?? "/", origin), tag: waiting.id };
}

type AdminFacts = {
  seats_requested: Seats & { company: string };
  rollout_stopped: { version: string; bad: number; given: number };
};
const adminWords: { [Event in keyof AdminFacts]: (facts: AdminFacts[Event]) => [string, ...string[]] } = {
  seats_requested: (asked) => [
    `${asked.company} asks for more seats: ${asked.number}`,
    `${asked.company} asks for ${seatWords(asked)}.`,
    "Approve or decline it in the console, under Seat requests.",
  ],
  rollout_stopped: ({ version, bad, given }) => [
    `Update ${version} was stopped`,
    `${bad} of the ${given} devices that were given version ${version} stopped or went silent. No other device gets it.`,
    "Open Program updates in the console.",
  ],
};

/** An email to those who run DayDesk itself. No customer changes its words. */
export function adminEmail({ event, facts, email, name }: Waiting): Email {
  const write = adminWords[event as keyof AdminFacts] as ((facts: unknown) => [string, ...string[]]) | undefined;
  if (!write) throw new Error(`No words for the message ${event}`);
  const [subject, ...paragraphs] = write(facts);
  const text = letter(paragraphs).replace("{{user_name}}", () => name ?? "");
  return { to: { email: email!, name: name ?? "" }, subject, text };
}
