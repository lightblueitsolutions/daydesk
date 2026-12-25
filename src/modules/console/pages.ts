import "server-only";

import { randomUUID } from "node:crypto";
import { refusedWith } from "@/lib/database/clients";
import { newBackupCodes } from "@/lib/two-factor";
import { inNamesOfNow } from "@/modules/audit/entry";
import { authenticatorBox, box, form, type Answers } from "./boxes";
import { html, type Part } from "./html";
import { go, page, type Shown } from "./page";
import { secondStep } from "./second-step";
import { codesList, savedTick } from "./set-up";
import { ask, cookieOf, cookies, dropCookie, fingerprint, report, type Visit } from "./visit";
import { count, hours, moment, size } from "./words";

/** A visit by someone who has signed in. */
export type SignedIn = Visit & {
  session: string;
  productId: string;
  /** Whether the last authenticator code is under 5 minutes old. Without that, every change asks for a new one. */
  fresh: boolean;
  codesLeft: number;
};

export async function signedIn(visit: Visit): Promise<SignedIn | Response> {
  const session = cookieOf(visit, cookies.session);
  if (!visit.request.cookies.has(cookies.session)) return go("/sign-in");
  const found = await ask<{ product_id: string; second_step_fresh: boolean; backup_codes_left: number } | null>(
    "console_session",
    { session_hash: session },
  );
  if (!found) return dropCookie(go("/sign-in?say=ended"), cookies.session);
  return {
    ...visit,
    session,
    productId: found.product_id,
    fresh: found.second_step_fresh,
    codesLeft: found.backup_codes_left,
  };
}

export const inside = (visit: SignedIn, shown: Omit<Shown, "productId">) =>
  page({ ...shown, productId: visit.productId });

/** Reads something for a page. */
export const read = <T>(visit: SignedIn, name: string, values: Record<string, unknown> = {}) =>
  ask<T>(name, { session_hash: visit.session, ...values });

/** A page couldn't be read. */
export function unread(visit: SignedIn, title: string, error: unknown) {
  if (refusedWith(error, "expired")) return dropCookie(go("/sign-in?say=ended"), cookies.session);
  report(error);
  const { pathname, search } = visit.request.nextUrl;
  return inside(visit, {
    title,
    problem: html`Couldn't load ${title.toLowerCase()}.
      <a href="${pathname.replace(/^\/console/, "") + search}">Retry</a>.`,
    body: html``,
    status: 500,
  });
}

export const whenNeeded = (visit: SignedIn, id?: string) => !visit.fresh && authenticatorBox(id);

/**
 * One change, folded away until it is opened. It stays open when something in it was wrong. Changes that stand on a page
 * more than once, such as one for each request, say in `on` which one they are for.
 */
export function folded(
  visit: SignedIn,
  answers: Answers,
  address: string,
  of: { does: string; on?: string; words: string; button?: string; boxes?: (answers: Answers) => Part },
) {
  const { does, on = "", words, button = words } = of;
  const mine = answers.typed?.does === does && (answers.typed.on ?? "") === on;
  return html`<details ${mine && html`open`}>
    <summary>${words}</summary>
    ${form(address, button, [of.boxes?.(mine ? answers : {}), whenNeeded(visit, `code-${does}${on && `-${on}`}`)], {
      does,
      ...(on && { on }),
      request: (mine && answers.typed?.request) || randomUUID(),
    })}
  </details>`;
}

const couldNot = "Couldn't save. Try again.";

/**
 * Does a change. It needs an authenticator code from the last 5 minutes, which the database checks as well. When
 * something is wrong, the page comes back with everything that was typed.
 */
export async function change(
  visit: SignedIn,
  work: () => Promise<Response>,
  again: (answers: Answers) => Promise<Response> | Response,
  words: { problems?: Record<string, string>; refusals?: Record<string, string> } = {},
) {
  const { code: _code, ...typed } = visit.typed;
  try {
    if (!visit.fresh) {
      const answer = visit.typed.code ? await secondStep(visit, visit.session) : "none";
      if (answer === "over") return dropCookie(go("/sign-in?say=ended"), cookies.session);
      if (answer !== "right") {
        const problems = {
          none: "Type an authenticator code. Nothing was changed.",
          wrong: "Authenticator code incorrect. Nothing was changed.",
        };
        return await again({ typed, problem: typeof answer === "string" ? problems[answer] : answer.wait });
      }
      visit.fresh = true;
    }
    return await work();
  } catch (error) {
    if (refusedWith(error, "expired")) return dropCookie(go("/sign-in?say=ended"), cookies.session);
    const refused = error instanceof Error && "code" in error ? String(error.code) : "";
    if (refused === "second_step_needed") {
      visit.fresh = false;
      return await again({ typed, problem: "Type an authenticator code. Nothing was changed." });
    }
    const field = /^invalid: (\w+)$/.exec(refused)?.[1];
    const problem = field && words.problems?.[field];
    if (problem) return await again({ typed, problem: "Look at the boxes below.", problems: { [field]: problem } });
    if (words.refusals?.[refused]) return await again({ typed, problem: words.refusals[refused] });
    report(error);
    return await again({ typed, problem: couldNot });
  }
}

/** A table that scrolls inside its own box on a phone. */
export const table = (name: string, columns: string[], rows: Part[][]) =>
  html`<div class="box" role="region" aria-label="${name}" tabindex="0">
    <table>
      <thead>
        <tr>
          ${columns.map((column) => html`<th scope="col">${column}</th>`)}
        </tr>
      </thead>
      <tbody>
        ${rows.map(
          (row) =>
            html`<tr>
              ${row.map((cell) => html`<td>${cell}</td>`)}
            </tr>`,
        )}
      </tbody>
    </table>
  </div>`;

const perPage = 50;
export const pageNumber = (query: URLSearchParams) => {
  const asked = Number(query.get("page"));
  return Number.isInteger(asked) && asked > 0 && asked < 1e6 ? asked : 1;
};

export function otherPages(query: URLSearchParams, address: string, total: number) {
  const now = pageNumber(query);
  const last = Math.max(1, Math.ceil(total / perPage));
  const to = (number: number, words: string) => {
    const details = new URLSearchParams(query);
    details.set("page", String(number));
    return html`<a href="${address}?${String(details)}">${words}</a> `;
  };
  if (last === 1 && now === 1) return html``;
  return html`<nav aria-label="Pages of this list">
    ${now > 1 && to(now - 1, "Previous")} Page ${now} of ${last} ${now < last && to(now + 1, "Next")}
  </nav>`;
}

export async function usagePage(visit: SignedIn) {
  type Row = {
    name: string;
    devices_used: number;
    device_seats: number;
    /** Seats that only a shared device can take. Not told in the minutes before the database knows them. */
    shared_seats_used?: number;
    shared_seats?: number;
    work_used: number;
    work_seats: number;
    devices_reporting: number;
    storage_bytes: number | null;
    live_view_minutes: number | null;
    versions: { version: string; devices: number }[];
  };
  const usage = await read<{ total: number; totals: Omit<Row, "name" | "versions">; rows: Row[] }>(
    visit,
    "console_usage",
    { page: pageNumber(visit.query) },
  );
  const cells = (row: Omit<Row, "name" | "versions">) => [
    `${row.devices_used - (row.shared_seats_used ?? 0)} of ${row.device_seats}`,
    `${row.shared_seats_used ?? 0} of ${row.shared_seats ?? 0}`,
    `${row.work_used} of ${row.work_seats}`,
    row.devices_reporting,
    size(row.storage_bytes),
    hours(row.live_view_minutes),
  ];
  const columns = [
    "Monitored device seats used",
    "Shared device seats used",
    "Work seats used",
    "Devices reporting",
    "Storage",
    "Live view this month",
  ];
  return inside(visit, {
    title: "Usage",
    body: html`<p>
        ${count(usage.total, "customer")} in all, without the demo company. Totals only. A device is reporting when it
        was heard from in the last day.
      </p>
      ${table(
        "Usage",
        ["Organisation name", ...columns, "Program versions"],
        [
          ...usage.rows.map((row) => [
            row.name,
            ...cells(row),
            row.versions.map(({ version, devices }) => `${version} (${devices})`).join(", ") || "None yet",
          ]),
          ["All customers", ...cells(usage.totals), ""],
        ],
      )}
      ${otherPages(visit.query, "/usage", usage.total)}`,
  });
}

type Settings = Record<string, string | number | null>;
const amountHint = "Leave it empty until it is decided.";
const priceBoxes = [
  ["device_list_price", "List price for one monitored device a month", amountHint],
  ["shared_list_price", "List price for one shared device a month", "Empty: the same as a monitored device."],
  ["work_list_price", "List price for one Work user a month", amountHint],
  [
    "device_lowest_price",
    "Lowest custom price for one monitored device a month",
    "Below it, the console warns you. Empty: no warning.",
  ],
  ["shared_lowest_price", "Lowest custom price for one shared device a month", "The same for a shared device."],
  ["work_lowest_price", "Lowest custom price for one Work user a month", "The same for a Work user."],
  ["yearly_discount_percent", "Discount for 12 months or more, in percent", "For list prices only."],
] as const;

export async function pricesPage(visit: SignedIn, answers: Answers = {}) {
  const now = await read<Settings>(visit, "console_settings");
  return inside(visit, {
    title: "Prices",
    done: !answers.problem && visit.query.get("done") === "saved" && "Saved.",
    problem: answers.problem,
    body: html`<p>
        In ${now.currency}, without tax. A change is for new customers and changed plans. It never changes a plan that
        is already running.
      </p>
      <p>
        A monitored device is used by one person or by several people, whoever owns it. A shared device is one that its
        company set up as Shared.
      </p>
      ${form("/prices", "Save", [
        // Not a price that the database doesn't know yet, in the minutes of a release: it would drop it without a word.
        priceBoxes
          .filter(([name]) => name in now)
          .map(([name, label, hint]) =>
            box(
              { name, label, hint, value: now[name], digits: true, optional: name !== "yearly_discount_percent" },
              answers,
            ),
          ),
        box({ name: "support_name", label: "DayDesk's support name", value: now.support_name }, answers),
        box(
          { name: "support_email", label: "DayDesk's support email", type: "email", value: now.support_email },
          answers,
        ),
        whenNeeded(visit),
      ])}`,
  });
}

export const savePrices = (visit: SignedIn) =>
  change(
    visit,
    async () => {
      const { code: _code, ...typed } = visit.typed;
      const filled = Object.fromEntries(Object.entries(typed).map(([name, value]) => [name, value.trim() || null]));
      await read(visit, "prices_save", { typed: filled });
      return go("/prices?done=saved");
    },
    (answers) => pricesPage(visit, answers),
    {
      problems: {
        ...Object.fromEntries(priceBoxes.map(([name]) => [name, "Enter an amount such as 450 or 450.50."])),
        yearly_discount_percent: "Enter a number from 0 to 100.",
        support_name: "Enter a name.",
        support_email: "Enter an email address.",
      },
    },
  );

type Change = { before: Record<string, unknown> | null; after: Record<string, unknown> | null };

/** Only what is different, such as "device seats: 10, now 12". */
function differences(change: Change) {
  const [before, after] = [inNamesOfNow(change.before), inNamesOfNow(change.after)];
  const names = Object.keys({ ...before, ...after }).filter(
    (name) => JSON.stringify(before?.[name]) !== JSON.stringify(after?.[name]),
  );
  return names.map((name) => {
    const [was, now] = [before?.[name], after?.[name]].map((value) => (value === null ? "empty" : value));
    return html`<div>
      ${name.replaceAll("_", " ")}: ${was !== undefined && `${was}, now `}${now === undefined ? "removed" : String(now)}
    </div>`;
  });
}

export async function activityPage(visit: SignedIn) {
  type Row = {
    at: string;
    who: string;
    action: string;
    customer: string | null;
    detail: string | null;
    before_after: Change | null;
    ip: string | null;
    device: string | null;
  };
  const { total, rows } = await read<{ total: number; rows: Row[] }>(visit, "console_activity", {
    page: pageNumber(visit.query),
  });
  return inside(visit, {
    title: "Activity",
    body: html`<p>
        Everything done in this console, newest first, in India's time. Nobody can change or remove a line.
      </p>
      ${table(
        "Activity",
        ["Time", "Who", "What", "Customer", "Details", "Internet address", "Device"],
        rows.map((row) => [
          moment(row.at),
          row.who,
          row.action,
          row.customer,
          [row.detail, row.before_after && differences(row.before_after)],
          row.ip,
          row.device,
        ]),
      )}
      ${otherPages(visit.query, "/activity", total)}`,
  });
}

export const backupCodesPage = (visit: SignedIn, answers: Answers = {}) =>
  inside(visit, {
    title: "Backup codes",
    problem: answers.problem,
    body: html`<p>
        You have ${count(visit.codesLeft, "backup code")} left. Each one works once in place of your authenticator app.
        New codes end the old ones.
      </p>
      ${form("/backup-codes", "Make 10 new codes", whenNeeded(visit))}`,
  });

export const makeBackupCodes = (visit: SignedIn) =>
  change(
    visit,
    async () => {
      const codes = newBackupCodes();
      await read(visit, "console_backup_codes_create", { code_hashes: codes.map(fingerprint) });
      return inside(visit, {
        title: "Save your backup codes",
        body: html`${codesList(codes)}
          <form action="/">${savedTick}<button>Finish</button></form>`,
      });
    },
    (answers) => backupCodesPage(visit, answers),
  );
