import { money } from "@/lib/formats";

export type Subscription = {
  plan: "monitoring" | "work" | "both";
  currency: string;
  discount_percent: number;
  pc_seats: number;
  pc_price: number;
  work_seats: number;
  work_price: number;
  monthly_total: number;
  pcs_used: number;
  pcs_waiting: number;
  work_used: number;
  paid_until: string | null;
  overdue: boolean;
  requests: SeatRequest[];
};

export type SeatRequest = {
  number: string;
  at: string;
  by: string;
  pc_seats: number;
  work_seats: number;
  state: "waiting" | "approved" | "declined";
};

export const waitingWords = (pcs: number) =>
  pcs === 1
    ? (["1 PC is waiting for a seat.", "It captures nothing until a seat is free."] as const)
    : ([`${pcs} PCs are waiting for a seat.`, "They capture nothing until a seat is free."] as const);

export const mostSeats = 10_000;

/** Reads one of the two boxes. An empty one asks for nothing. */
export function seatsTyped(typed: FormData, name: "pcs" | "work") {
  const words = String(typed.get(name) ?? "").trim() || "0";
  const seats = /^\d{1,6}$/.test(words) ? Number(words) : NaN;
  return seats <= mostSeats ? seats : undefined;
}

/** What was asked for: "3 PC and 0 Work seats", or only the part that the plan has. */
export function askedWords(typed: FormData) {
  const [pcs, work] = [seatsTyped(typed, "pcs"), seatsTyped(typed, "work")];
  if (typed.has("pcs") && typed.has("work")) return `${pcs} PC and ${work} Work seats`;
  const [seats, kind] = typed.has("pcs") ? [pcs, "PC"] : [work, "Work"];
  return `${seats} ${kind} seat${seats === 1 ? "" : "s"}`;
}

export const price = (amount: number, { currency }: Pick<Subscription, "currency">) => money(amount, currency);
