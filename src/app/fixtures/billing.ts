import type { BudgetLine, BudgetsPage, Client, ClientsPage, ProjectBudget, RatesPage } from "@/modules/work/billing";
import { demoChoices } from "./work";
import made from "./work.json";

const client = (
  code: string,
  [name, country, currency, terms, tax_id, contact_name, phone]: [
    string,
    string | null,
    string,
    string | null,
    string | null,
    string | null,
    string | null,
  ],
  projects: number,
): Client => ({ id: code, code, name, country, currency, terms, tax_id, contact_name, phone, projects });

/** The prototype's clients, rates and budgets. */
export const demoClients: ClientsPage = {
  may_edit: true,
  found: 4,
  currency: "INR",
  country: "IN",
  archived_found: 0,
  archived: [],
  clients: [
    client(
      "CL-01",
      [
        "Gulf Harbour Foods LLC",
        "United Arab Emirates",
        "AED",
        "30 days",
        "TRN 100-2345-6789 (sample)",
        "Omar Haddad",
        "+971 4 000 1234",
      ],
      2,
    ),
    client(
      "CL-02",
      [
        "Van der Berg Imports BV",
        "Netherlands",
        "EUR",
        "45 days",
        "VAT NL000000000B01 (sample)",
        "Sanne de Vries",
        "+31 10 000 0000",
      ],
      1,
    ),
    client(
      "CL-03",
      [
        "Pacific Spice Traders Pte Ltd",
        "Singapore",
        "USD",
        "30 days",
        "UEN 200000000K (sample)",
        "Lim Wei",
        "+65 6000 0000",
      ],
      1,
    ),
    client("CL-04", ["Demo Exports (internal)", "India", "INR", null, null, "Arjun Menon", "+91 484 400 1100"], 5),
  ],
};
export const noClients: ClientsPage = { ...demoClients, found: 0, clients: [] };
/** For someone who only reads: more than one page, a client with just a name, and archived ones. */
export const oddClients: ClientsPage = {
  ...demoClients,
  found: 75,
  clients: [
    client(
      "CL-05",
      ["A client with a very long registered name, Sons and Daughters Trading", null, "BHD", null, null, null, null],
      0,
    ),
    ...demoClients.clients.slice(0, 1),
  ],
  archived_found: 1,
  archived: [demoClients.clients[1]!],
};

export const demoRates: RatesPage = {
  may_edit: true,
  today: demoChoices.today,
  currency: "INR",
  found: 4,
  rates: [
    { id: "1", level: "client", for: "Gulf Harbour Foods LLC", amount: 180, currency: "AED", starts_on: "2026-12-01" },
    { id: "2", level: "project", for: "P005 Rotterdam shipment", amount: 55, currency: "EUR", starts_on: "2026-12-08" },
    { id: "3", level: "role", for: "Documentation Executive", amount: 1200, currency: "INR", starts_on: "2026-04-01" },
    { id: "4", level: "person", for: "Faizal Rahman", amount: 2500, currency: "INR", starts_on: "2026-04-01" },
  ],
  currencies: [
    { currency: "USD", history: [{ per_unit: 84.95, starts_on: "2026-12-01" }] },
    { currency: "EUR", history: [{ per_unit: 89.4, starts_on: "2026-12-01" }] },
    { currency: "AED", history: [{ per_unit: 23.13, starts_on: "2026-12-01" }] },
  ],
  choices: {
    person: demoChoices.people.map(({ id, name }) => ({ id, name })),
    role: [{ id: "Documentation Executive", name: "Documentation Executive" }],
    project: made.projects.map(({ code, name }) => ({ id: code, name: `${code} ${name}` })),
    client: demoClients.clients.map(({ id, name }) => ({ id, name })),
  },
};
export const noRates: RatesPage = {
  ...demoRates,
  found: 0,
  rates: [],
  currencies: [],
  choices: { person: [], role: [], project: [], client: [] },
};
/** Rates with parts of a rupee, and a currency that had other rates before. */
export const oddRates: RatesPage = {
  ...demoRates,
  found: 60,
  rates: [{ ...demoRates.rates[2]!, amount: 1234567.5 }, ...demoRates.rates],
  currencies: [
    {
      currency: "USD",
      history: [
        { per_unit: 84.953125, starts_on: "2026-12-15" },
        { per_unit: 84.95, starts_on: "2026-12-01" },
      ],
    },
    ...demoRates.currencies.slice(1),
  ],
};

const budgets: [code: string, hours: number, amount?: number][] = [
  ["P001", 120, 240_000],
  ["P009", 40, 60_000],
  ["P002", 80],
  ["P003", 36],
  ["P004", 160, 180_000],
  ["P005", 60, 150_000],
  ["P006", 70, 120_000],
  ["P007", 50],
  ["P008", 30],
];
const used = (code: string) =>
  made.tasks.filter((one) => one.code.startsWith(`${code}-`)).reduce((sum, one) => sum + one.logged_min, 0);
const weeks = ["2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21"];

/** Without the amounts used, which the prototype doesn't have. That is what someone who doesn't read rates sees. */
export const demoBudgets: BudgetsPage = {
  found: budgets.length,
  today: demoChoices.today,
  currency: "INR",
  is_team: false,
  projects: budgets.map(([code, hours, amount]) => ({
    code,
    name: made.projects.find((one) => one.code === code)!.name,
    used_min: used(code),
    budget_min: hours * 60,
    budget_amount: amount ?? null,
    is_over: false,
  })),
  weeks: {
    code: "P004",
    name: "Trade fair catalogue 2027",
    minutes: [8, 14, 22, 31, 26, 19].map((hours, place) => ({ week: weeks[place]!, minutes: hours * 60 })),
  },
};
export const noBudgets: BudgetsPage = { ...demoBudgets, found: 0, projects: [], weeks: null };

const money = { budget_min: null, budget_amount: 50_000 };
const lines: BudgetLine[] = [
  { used_min: 6200, budget_min: 6000, budget_amount: 240_000, is_over: true, used_amount: 180_000, unpriced_min: 0 },
  { used_min: 5100, budget_min: 6000, budget_amount: null, is_over: false, used_amount: 90_000, unpriced_min: 210 },
  { used_min: 330, ...money, is_over: false, used_amount: 11_500.5, unpriced_min: 45 },
  { used_min: 330, ...money, is_over: false },
];
/** Over, nearly used, and in money only: with the amounts, and as someone sees it who doesn't read rates. */
export const oddBudgets: BudgetsPage = {
  ...demoBudgets,
  found: 60,
  is_team: true,
  projects: lines.map((line, place) => ({ ...demoBudgets.projects[place]!, ...line })),
  weeks: { ...demoBudgets.weeks!, minutes: weeks.map((week) => ({ week, minutes: 0 })) },
};

export const demoBudget: ProjectBudget = { currency: "INR", may_edit: true, budget: demoBudgets.projects[0] };
export const noBudget: ProjectBudget = { currency: "INR", may_edit: true };
export const overBudget: ProjectBudget = { currency: "INR", may_edit: false, budget: lines[0] };
