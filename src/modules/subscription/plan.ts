import { money } from "@/lib/formats";

export type Subscription = {
  plan: "monitoring" | "work" | "both";
  currency: string;
  discount_percent: number;
  device_seats: number;
  device_price: number;
  work_seats: number;
  work_price: number;
  monthly_total: number;
  devices_used: number;
  devices_waiting: number;
  work_used: number;
  paid_until: string | null;
  overdue: boolean;
  requests: SeatRequest[];
};

export type SeatRequest = {
  number: string;
  at: string;
  by: string;
  device_seats: number;
  work_seats: number;
  state: "waiting" | "approved" | "declined";
};

export const waitingWords = (devices: number) =>
  devices === 1
    ? (["1 device is waiting for a seat.", "It captures nothing until a seat is free."] as const)
    : ([`${devices} devices are waiting for a seat.`, "They capture nothing until a seat is free."] as const);

export const mostSeats = 10_000;

/** Reads one of the two boxes. An empty one asks for nothing. */
export function seatsTyped(typed: FormData, name: "devices" | "work") {
  const words = String(typed.get(name) ?? "").trim() || "0";
  const seats = /^\d{1,6}$/.test(words) ? Number(words) : NaN;
  return seats <= mostSeats ? seats : undefined;
}

/** What was asked for: "3 device and 0 Work seats", or only the part that the plan has. */
export function askedWords(typed: FormData) {
  const [devices, work] = [seatsTyped(typed, "devices"), seatsTyped(typed, "work")];
  if (typed.has("devices") && typed.has("work")) return `${devices} device and ${work} Work seats`;
  const [seats, kind] = typed.has("devices") ? [devices, "device"] : [work, "Work"];
  return `${seats} ${kind} seat${seats === 1 ? "" : "s"}`;
}

export const price = (amount: number, { currency }: Pick<Subscription, "currency">) => money(amount, currency);
