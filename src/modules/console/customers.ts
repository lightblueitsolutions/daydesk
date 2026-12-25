import "server-only";

import { randomUUID } from "node:crypto";
import { hostIn } from "@/lib/database/visitor";
import { sendNow } from "@/modules/messages/send";
import { siteAddress } from "@/modules/sign-in/addresses";
import { box, form, type Answers } from "./boxes";
import { invitationEmail } from "./emails";
import { html, type Part } from "./html";
import { go, notFound } from "./page";
import { change, folded, inside, otherPages, pageNumber, read, table, whenNeeded, type SignedIn } from "./pages";
import { openMedia } from "./support";
import { fingerprint, newToken, report } from "./visit";
import {
  alreadyDone,
  count,
  day,
  daysLeft,
  length,
  money,
  planNames,
  statusNames,
  today,
  type Plan,
  type Status,
} from "./words";

const listed = <K extends string>(names: Record<K, string>) => Object.entries(names) as [K, string][];
const known = <K extends string>(names: Record<K, string>, asked: string | null) =>
  asked && asked in names ? (asked as K) : null;

type Row = {
  id: string;
  name: string;
  org_id: string;
  status: Status;
  is_demo: boolean;
  plan: Plan | null;
  term_start: string | null;
  term_end: string | null;
  days_left: number | null;
  last_paid_on: string | null;
  subscriber_since: string | null;
};

export async function customersPage(visit: SignedIn) {
  const { query } = visit;
  const [search, status, plan] = [
    query.get("search") ?? "",
    known(statusNames, query.get("status")),
    known(planNames, query.get("plan")),
  ];
  const ending = query.get("ending") === "yes";
  const { total, rows } = await read<{ total: number; rows: Row[] }>(visit, "console_customers", {
    search,
    status_is: status,
    plan_is: plan,
    ending_soon: ending,
    page: pageNumber(query),
  });
  return inside(visit, {
    title: "Customers",
    body: html`<p><a href="/customers/new">Create a customer</a></p>
      <form class="row">
        ${box({ name: "search", label: "Name or Organisation ID", value: search, optional: true })}
        ${box({ name: "status", label: "Status", value: status, options: [["", "All"], ...listed(statusNames)], optional: true })}
        ${box({ name: "plan", label: "Plan", value: plan, options: [["", "All"], ...listed(planNames)], optional: true })}
        <p>
          <input type="checkbox" id="ending" name="ending" value="yes" ${ending && html`checked`} />
          <label class="tick" for="ending">Ends within 30 days</label>
        </p>
        <p><button>Show</button></p>
      </form>
      ${
        rows.length === 0
          ? html`<p>No customers found.</p>`
          : table(
              "Customers",
              [
                "Organisation name",
                "Organisation ID",
                "Status",
                "Current plan",
                "Subscription term",
                "End date",
                "Payment dates",
                "Subscriber since",
              ],
              rows.map((row) => [
                html`<a href="/customers/${row.id}">${row.name}</a>${row.is_demo && " (demo)"}`,
                html`${row.org_id} <button type="button" data-copy="${row.org_id}">Copy</button>`,
                statusNames[row.status],
                row.plan ? planNames[row.plan] : "None",
                row.term_start && row.term_end
                  ? `${day(row.term_start)} to ${day(row.term_end)}, ${length(row.term_start, row.term_end)}`
                  : "None",
                row.days_left !== null &&
                  html`<span class="${row.days_left <= 30 && "soon"}"
                    >${day(row.term_end)}, ${daysLeft(row.days_left)}</span
                  >`,
                html`${day(row.last_paid_on)} <a href="/customers/${row.id}#payments">Show all</a>`,
                day(row.subscriber_since),
              ]),
            )
      }
      ${otherPages(query, "/", total)}`,
  });
}

const seatProblem = "Enter a whole number that fits the plan.";
const priceProblem = "Enter an amount such as 450 or 450.50.";
const dateProblem = "Enter a date.";
const planProblems = {
  plan: "Choose a plan.",
  price: "Choose a price.",
  device_seats: seatProblem,
  shared_seats: seatProblem,
  work_seats: seatProblem,
  device_price: priceProblem,
  shared_price: priceProblem,
  work_price: priceProblem,
};
const noListPrice = "There is no list price yet. Set it on the Prices page, or choose a custom price.";

type Term = {
  plan: Plan;
  device_seats: number;
  shared_seats: number;
  work_seats: number;
  price: "list" | "custom";
  device_price: number;
  shared_price: number;
  work_price: number;
  discount_percent: number;
  currency: string;
  term_start: string;
  term_end: string;
};

/** How many devices have a seat or wait for one, and how many of them are shared. */
type InUse = { devices_used: number; shared_used: number; devices_waiting: number; shared_waiting: number };

/** What a customer has set up, beside the box in which too low a number would stop some of it. */
function setUpNow(inUse?: InUse) {
  if (!inUse) return { monitored: "", shared: "" };
  const shared = inUse.shared_used + inUse.shared_waiting;
  return {
    monitored: ` Set up now: ${inUse.devices_used + inUse.devices_waiting - shared}.`,
    shared: ` Set up now: ${shared}.`,
  };
}

/** In the minutes before the database knows seats for shared devices, it would drop what is typed for them without a word. */
const knowsShared = (now?: Term) => now?.shared_seats !== undefined || !now;

const planBoxes = (answers: Answers, now?: Term, inUse?: InUse) => [
  box({ name: "plan", label: "Plan", options: listed(planNames), value: now?.plan ?? "both" }, answers),
  box(
    {
      name: "device_seats",
      label: "Monitored device seats",
      digits: true,
      value: now?.device_seats,
      hint: `For devices used by one person or several people. 0 when the plan is Work.${setUpNow(inUse).monitored}`,
    },
    answers,
  ),
  knowsShared(now) &&
    box(
      {
        name: "shared_seats",
        label: "Shared device seats",
        digits: true,
        value: now?.shared_seats ?? 0,
        hint: `Only for devices set up as Shared. When these are full, a shared device takes a free monitored seat.${setUpNow(inUse).shared}`,
      },
      answers,
    ),
  box(
    {
      name: "work_seats",
      label: "Work seats",
      digits: true,
      value: now?.work_seats,
      hint: "0 when the plan is Monitoring.",
    },
    answers,
  ),
  box(
    {
      name: "price",
      label: "Price",
      options: [
        ["list", "List price"],
        ["custom", "Custom price"],
      ],
      value: now?.price ?? "list",
    },
    answers,
  ),
  box(
    {
      name: "device_price",
      label: "Price for one monitored device a month",
      digits: true,
      value: now?.device_price,
      hint: "For a custom price only.",
      optional: true,
    },
    answers,
  ),
  knowsShared(now) &&
    box(
      {
        name: "shared_price",
        label: "Price for one shared device a month",
        digits: true,
        // Only one of its own stands here. The same price goes on following the one for a monitored device.
        value: now?.shared_price === now?.device_price ? undefined : now?.shared_price,
        hint: "For a custom price only. Empty: the same as a monitored device.",
        optional: true,
      },
      answers,
    ),
  box(
    {
      name: "work_price",
      label: "Price for one Work user a month",
      digits: true,
      value: now?.work_price,
      hint: "For a custom price only.",
      optional: true,
    },
    answers,
  ),
];

export const newCustomerPage = (visit: SignedIn, answers: Answers = {}) =>
  inside(visit, {
    title: "Create a customer",
    problem: answers.problem,
    body: form(
      "/customers/new",
      "Create customer",
      [
        html`<h2>Company</h2>`,
        box({ name: "name", label: "Company name" }, answers),
        box(
          { name: "short_name", label: "Short name", hint: "For menus and narrow places. At most 40 characters." },
          answers,
        ),
        box({ name: "location", label: "First location", value: "Head Office" }, answers),
        box({ name: "area", label: "First area in it", value: "Management" }, answers),
        html`<h2>Subscription</h2>`,
        planBoxes(answers),
        box({ name: "starts_on", label: "Starts on", type: "date", value: today() }, answers),
        box({ name: "months", label: "Months", digits: true, value: 12 }, answers),
        html`<h2>Super Admin</h2>
          <p>They get an invitation by email, and are the customer's support contact until they change it.</p>`,
        box({ name: "first_name", label: "First name" }, answers),
        box({ name: "last_name", label: "Last name", optional: true }, answers),
        box({ name: "email", label: "Super Admin's email", type: "email" }, answers),
        box(
          { name: "phone", label: "Super Admin's mobile number", type: "tel", hint: "With the country code: +91…" },
          answers,
        ),
        html`<h2>Written confirmation</h2>
          <p>
            The customer has confirmed in writing that it may monitor its own devices for work, and that it tells its
            people.
          </p>`,
        box({ name: "basis_confirmed_on", label: "Confirmed on", type: "date" }, answers),
        box({ name: "basis_confirmed_by", label: "Confirmed by", hint: "The person's name." }, answers),
        whenNeeded(visit),
      ],
      { request: answers.typed?.request ?? randomUUID() },
    ),
  });

type Invited = { email: string; first_name: string; company: string };

async function sendInvitation(visit: SignedIn, { email, first_name, company }: Invited, link: string) {
  try {
    const site = siteAddress("monitor", hostIn(visit.request.headers));
    await sendNow(invitationEmail({ email, name: first_name }, company, `${site}/invite/${link}`));
    return true;
  } catch (error) {
    report(error);
    return false;
  }
}

export const createCustomer = (visit: SignedIn) =>
  change(
    visit,
    async () => {
      const { code: _code, request, ...typed } = visit.typed;
      const link = newToken();
      const made = await read<Invited & { id: string; below_lowest: boolean; repeated: boolean }>(
        visit,
        "customer_create",
        {
          request_id: request,
          typed: { ...typed, phone: typed.phone?.replace(/[\s()-]/g, "") },
          link_hash: fingerprint(link),
        },
      );
      // The first copy of this form made the invitation, and nobody knows here whether its email went out.
      const done = made.repeated ? "again" : (await sendInvitation(visit, made, link)) ? "created" : "not-invited";
      return go(`/customers/${made.id}?done=${done}${made.below_lowest ? "&low=yes" : ""}`);
    },
    (answers) => newCustomerPage(visit, answers),
    {
      problems: {
        ...planProblems,
        name: "Enter 2 to 120 characters.",
        short_name: "Enter 2 to 40 characters.",
        location: "Enter 2 to 120 characters.",
        area: "Enter 2 to 120 characters.",
        starts_on: dateProblem,
        months: "Enter 1 to 60.",
        first_name: "Enter a name.",
        last_name: "Use at most 50 characters.",
        email: "Enter an email address.",
        phone: "Enter a number with its country code, such as +91 98765 43210.",
        basis_confirmed_on: "Enter the date of the confirmation. It can't be in the future.",
        basis_confirmed_by: "Enter the person's name.",
      },
      refusals: {
        "duplicate: email": "Couldn't create the customer: this email is already used. Use another email.",
        no_list_price: noListPrice,
      },
    },
  );

type Payment = {
  id: string;
  number: string;
  amount: number;
  currency: string;
  due_on: string;
  covers_until: string;
  paid_on: string | null;
  reference: string | null;
  status: "due" | "paid";
  overdue: boolean;
  plan: Plan;
};
type Customer = {
  id: string;
  name: string;
  org_id: string;
  status: Status;
  is_demo: boolean;
  owner_joined: boolean;
  basis_confirmed_on: string | null;
  term: Term | null;
  terms: Term[];
  in_use?: InUse;
  payments: Payment[];
};

const doneWords: Record<string, string> = {
  created: "Customer created. The invitation is on its way.",
  again: "Customer created. If the invitation doesn't arrive, send it again below.",
  "not-invited": "Customer created, but we couldn't send the invitation. Send it again below.",
  invited: "Invitation sent. The link before it has stopped working.",
  "invite-failed": "We couldn't send the email. Try again.",
  plan: "Plan changed.",
  invoice: "Invoice added.",
  paid: "Payment recorded.",
  unlocked: "Payment recorded and customer unlocked.",
  lock: "Customer locked.",
  unlock: "Customer unlocked.",
};

function whatHappened(query: URLSearchParams) {
  const done = query.get("done") ?? "";
  const until = query.get("until") ?? "";
  const words =
    done === "renewed" && /^\d{4}-\d{2}-\d{2}$/.test(until) ? `Renewed until ${day(until)}.` : doneWords[done];
  return words && `${words}${query.get("low") ? " The custom price is below the lowest price." : ""}`;
}

export async function customerPage(visit: SignedIn, answers: Answers = {}) {
  const customer = isId(visit.path[1])
    ? await read<Customer | null>(visit, "console_customer", { customer: visit.path[1] })
    : null;
  if (!customer) return notFound();
  const { id, term, payments } = customer;
  const at = `/customers/${id}`;
  const due = payments.filter((payment) => payment.status === "due");
  const part = (does: string, words: string, button: string, boxes: (answers: Answers) => Part) =>
    folded(visit, answers, at, { does, words, button, boxes });
  return inside(visit, {
    title: customer.name,
    done: !answers.problem && whatHappened(visit.query),
    problem: answers.problem,
    body: html`<dl>
        <dt>Organisation ID</dt>
        <dd>${customer.org_id} <button type="button" data-copy="${customer.org_id}">Copy</button></dd>
        <dt>Status</dt>
        <dd>${statusNames[customer.status]}${customer.is_demo && ", demo company"}</dd>
        <dt>Current plan</dt>
        <dd>
          ${
            term
              ? html`${planNames[term.plan]}<br />${seats(term)}${term.discount_percent > 0 && `, ${term.discount_percent}% off`}`
              : "None"
          }
        </dd>
        <dt>Current term</dt>
        <dd>
          ${term ? `${day(term.term_start)} to ${day(term.term_end)}, ${length(term.term_start, term.term_end)}` : "None"}
        </dd>
        <dt>Super Admin</dt>
        <dd>${customer.owner_joined ? "Has joined" : "Invited, hasn't joined yet"}</dd>
        <dt>Written confirmation</dt>
        <dd>${day(customer.basis_confirmed_on)}</dd>
      </dl>
      <h2>Changes</h2>
      ${term && part("plan", "Change the plan", "Save plan", (typed) => planBoxes(typed, term, customer.in_use))}
      ${
        term &&
        part("renew", "Renew", "Renew", (typed) => [
          html`<p>A new term starts the day after the last one ends, with the same plan and prices.</p>`,
          box({ name: "months", label: "Months", digits: true, value: 12 }, typed),
        ])
      }
      ${term && part("invoice", "Add an invoice", "Add invoice", (typed) => invoiceBoxes(typed, term))}
      ${due.length > 0 && part("payment", "Record a payment", "Record payment", (typed) => paymentBoxes(typed, due))}
      ${!customer.owner_joined && part("invite", "Send the invitation again", "Send invitation", () => html`<p>The link in the last invitation stops working.</p>`)}
      ${customer.status === "active" && part("lock", "Lock this customer", "Lock", () => html`<p>Its people can't open DayDesk until you unlock it. Nothing is deleted.</p>`)}
      ${customer.status === "locked" && part("unlock", "Unlock this customer", "Unlock", () => html`<p>Its people can open DayDesk again at once.</p>`)}
      ${customer.status !== "cancelled" && part("media", "Open screenshots and recordings", "Open", () => html`<p>Only while the customer's support access is on. The customer's audit trail shows every opening.</p>`)}
      <h2 id="payments">Payments</h2>
      ${
        payments.length === 0
          ? html`<p>No invoices yet.</p>`
          : table(
              "Payments",
              [
                "Invoice",
                "Amount",
                "Due on",
                "Covers until",
                "Paid on",
                "Payment reference",
                "Plan paid for",
                "Status",
              ],
              payments.map((payment) => [
                payment.number,
                money(payment.amount, payment.currency),
                day(payment.due_on),
                day(payment.covers_until),
                day(payment.paid_on),
                payment.reference,
                planNames[payment.plan],
                payment.status === "paid" ? "Paid" : payment.overdue ? html`<span class="soon">Overdue</span>` : "Due",
              ]),
            )
      }
      <h2>Terms</h2>
      ${table(
        "Terms",
        ["Starts", "Ends", "Plan", "Seats and prices a month"],
        customer.terms.map((one) => [day(one.term_start), day(one.term_end), planNames[one.plan], seats(one)]),
      )}`,
  });
}

/** Such as "12 monitored device seats at ₹450.00, 5 Work seats at ₹90.00". */
const seats = (term: Term) =>
  [
    term.device_seats > 0 &&
      `${count(term.device_seats, "monitored device seat")} at ${money(term.device_price, term.currency)}`,
    term.shared_seats > 0 &&
      `${count(term.shared_seats, "shared device seat")} at ${money(term.shared_price, term.currency)}`,
    term.work_seats > 0 && `${count(term.work_seats, "Work seat")} at ${money(term.work_price, term.currency)}`,
  ]
    .filter(Boolean)
    .join(", ");

const invoiceBoxes = (answers: Answers, term: Term) => [
  html`<p>Invoices are made outside DayDesk. This only keeps track of them.</p>`,
  box({ name: "number", label: "Invoice number" }, answers),
  box({ name: "amount", label: `Amount in ${term.currency}`, digits: true }, answers),
  box({ name: "due_on", label: "Due on", type: "date" }, answers),
  box(
    { name: "covers_until", label: "Covers until", type: "date", hint: "The last day this invoice pays for." },
    answers,
  ),
];

const paymentBoxes = (answers: Answers, due: Payment[]) => [
  box(
    {
      name: "payment_id",
      label: "Invoice",
      options: due.map((payment) => [
        payment.id,
        `${payment.number}, ${money(payment.amount, payment.currency)}, due ${day(payment.due_on)}`,
      ]),
    },
    answers,
  ),
  box({ name: "paid_on", label: "Paid on", type: "date", value: today() }, answers),
  box(
    { name: "reference", label: "Payment reference", hint: "Such as the bank's transfer number. Never a card number." },
    answers,
  ),
];

const isId = (text: string | undefined) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(text ?? "");

export function changeCustomer(visit: SignedIn) {
  const customer = visit.path[1];
  const { code: _code, does = "", request, ...typed } = visit.typed;
  if (!isId(customer)) return notFound();
  const done = (words: string) => go(`/customers/${customer}?done=${words}`);
  const work: Record<string, () => Promise<Response>> = {
    plan: async () => {
      const { below_lowest } = await read<{ below_lowest: boolean }>(visit, "customer_update_plan", {
        request_id: request,
        customer,
        typed,
      });
      return done(`plan${below_lowest ? "&low=yes" : ""}`);
    },
    renew: async () => {
      const months = Number(typed.months);
      const { term_end } = await read<{ term_end: string }>(visit, "customer_renew", {
        request_id: request,
        customer,
        months: Number.isInteger(months) && months < 1000 ? months : 0,
      });
      return done(`renewed&until=${term_end}`);
    },
    invoice: async () => {
      await read(visit, "invoice_add", { request_id: request, customer, typed });
      return done("invoice");
    },
    payment: async () => {
      const { unlocked } = await read<{ unlocked: boolean }>(visit, "payment_record", { request_id: request, typed });
      return done(unlocked ? "unlocked" : "paid");
    },
    invite: async () => {
      const link = newToken();
      const invited = await read<Invited>(visit, "customer_invite", { customer, link_hash: fingerprint(link) });
      return done((await sendInvitation(visit, invited, link)) ? "invited" : "invite-failed");
    },
    lock: async () => {
      await read(visit, "customer_lock", { customer });
      return done("lock");
    },
    unlock: async () => {
      await read(visit, "customer_unlock", { customer });
      return done("unlock");
    },
  };
  if (does === "media") return openMedia(visit, customer!, (answers) => customerPage(visit, answers));
  if (!Object.hasOwn(work, does)) return notFound();
  return change(visit, work[does]!, (answers) => customerPage(visit, answers), {
    problems: {
      ...planProblems,
      months: "Enter 1 to 60.",
      number: "Use letters, digits, spaces and / . _ - only.",
      amount: priceProblem,
      due_on: dateProblem,
      covers_until: dateProblem,
      paid_on: "Enter the date of the payment. It can't be in the future.",
      reference: "Enter 2 to 60 characters. Never a card or account number.",
    },
    refusals: {
      no_list_price: noListPrice,
      "duplicate: number": "This customer already has an invoice with that number.",
      in_use: alreadyDone,
      not_found: "It is no longer there. The page now shows how it is.",
    },
  });
}
