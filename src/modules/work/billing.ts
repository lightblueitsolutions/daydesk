import { day, grouped, money } from "@/lib/formats";
import type { Mark } from "@/ui/marks";

export type Client = {
  id: string;
  code: string;
  name: string;
  country: string | null;
  currency: string;
  terms: string | null;
  tax_id: string | null;
  contact_name: string | null;
  phone: string | null;
  projects: number;
};
export type ClientsPage = {
  may_edit: boolean;
  /** Without the archived ones. */
  found: number;
  clients: Client[];
  archived_found: number;
  archived: Client[];
  /** The company's own, which a new client starts with. */
  currency: string;
  country: string;
};
export const clientsAddress = ({ page = 1, archived = 1 }) => {
  const asked = new URLSearchParams({
    ...(page > 1 && { page: `${page}` }),
    ...(archived > 1 && { archived: `${archived}` }),
  });
  return asked.size ? `/work-clients?${asked}` : "/work-clients";
};
export const paymentTerms = ["Advance", "15 days", "30 days", "45 days", "60 days"];

export const rateLevels = ["person", "role", "project", "client"] as const;
export type RateLevel = (typeof rateLevels)[number];
export type Rate = {
  id: string;
  level: RateLevel;
  /** The name of the person, role, project or client. */
  for: string;
  amount: number;
  currency: string;
  starts_on: string;
};
type ExchangeRate = { per_unit: number; starts_on: string };
export type RatesPage = {
  may_edit: boolean;
  today: string;
  currency: string;
  found: number;
  rates: Rate[];
  /** The newest rate of each first, then the ones before it. */
  currencies: { currency: string; history: ExchangeRate[] }[];
  /** Only for someone who may add a rate. */
  choices: Record<RateLevel, { id: string; name: string }[]> | null;
};

export type BudgetLine = {
  used_min: number;
  budget_min: number | null;
  budget_amount: number | null;
  /** By the hours only, for someone who may not read rates. */
  is_over: boolean;
  /** Only for someone who may read rates: with the hours they say what an hour costs. */
  used_amount?: number;
  unpriced_min?: number;
};
export type ProjectBudget = { currency: string; may_edit: boolean; budget?: BudgetLine };
export type BudgetsPage = {
  found: number;
  projects: (BudgetLine & { code: string; name: string })[];
  today: string;
  currency: string;
  is_team: boolean;
  weeks: { code: string; name: string; minutes: { week: string; minutes: number }[] } | null;
};

/** 2026-12-01 as "01 Dec 2026". */
export const longDay = (date: string) => day(date).replace(/^\d /, "0$&");

/** "₹1,200 / hour" in the company's own currency, and "AED 180 / hour" in another. */
export const rateWords = ({ amount, currency }: Pick<Rate, "amount" | "currency">, own: string) =>
  `${currency === own ? money(amount, currency) : `${currency} ${grouped(amount)}`} / hour`;

/** Two decimals, and more when they were typed. */
export const perUnitWords = (rate: number) => rate.toFixed(Math.max(2, `${rate}`.split(".")[1]?.length ?? 0));

/** ₹ for INR, and the code for a currency without a sign of its own. */
export const signOf = (currency: string) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency })
    .formatToParts(0)
    .find(({ type }) => type === "currency")!.value;

/** Every currency in use, the given ones first. */
export function currencyChoices(first: string[]) {
  const names = new Intl.DisplayNames("en", { type: "currency" });
  const known = Intl.supportedValuesOf("currency")
    .map((value) => ({ value, name: names.of(value) ?? value }))
    // A currency that ended has its years in its name.
    .filter(({ value, name }) => name !== value && !/\d{4}/.test(name));
  const ahead = [...new Set(first)];
  return [
    ...ahead.map((value) => ({ value, label: `${value} · ${names.of(value) ?? value}` })),
    ...known
      .filter(({ value }) => !ahead.includes(value))
      .map(({ value, name }) => ({ value, label: `${value} · ${name}` })),
  ];
}
export const usualCurrencies = ["INR", "USD", "EUR", "AED"];

const hoursOf = (minutes: number) => `${(minutes / 60).toFixed(1)}h`;
export const usedHours = ({ used_min }: Pick<BudgetLine, "used_min">) => hoursOf(used_min);
export const budgetHours = (minutes: number) => `${+(minutes / 60).toFixed(2)}h`;

/** How far a project is with its budget: by hours or by money, whichever is further. Nothing for a budget in money only
 * and someone who may not read rates. */
export function budgetLook({ used_min, budget_min, used_amount, budget_amount, is_over }: BudgetLine) {
  const shares = [
    budget_min && (used_min / budget_min) * 100,
    budget_amount && used_amount !== undefined && (used_amount / budget_amount) * 100,
  ].filter((share) => typeof share === "number");
  if (is_over) return { percent: 100, mark: "danger" as Mark, colour: "var(--danger)", words: "Over budget" };
  if (!shares.length) return undefined;
  // It isn't 100% before the budget is used up.
  const percent = Math.min(99, Math.round(Math.max(...shares)));
  return percent > 80
    ? { percent, mark: "warning" as Mark, colour: "var(--warning)", words: `${percent}% used` }
    : { percent, mark: "success" as Mark, colour: "var(--accent)", words: `${percent}% used` };
}

/** "₹50,000 used" and "3.5h without a rate". Nothing for someone who may not read rates. */
export const spentWords = ({ used_amount, unpriced_min }: BudgetLine, currency: string) =>
  used_amount === undefined
    ? []
    : [`${money(used_amount, currency)} used`, ...(unpriced_min ? [`${hoursOf(unpriced_min)} without a rate`] : [])];

export function budgetsAddress({ page = 1, chosen }: { page?: number; chosen?: string }) {
  const asked = new URLSearchParams({ ...(page > 1 && { page: `${page}` }), ...(chosen && { project: chosen }) });
  return asked.size ? `/work-budgets?${asked}` : "/work-budgets";
}
