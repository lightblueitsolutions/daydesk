import { money } from "@/lib/formats";
import { seatWords } from "@/modules/messages/facts";

export type Subscription = {
  plan: "monitoring" | "work" | "both";
  currency: string;
  discount_percent: number;
  /** For devices that one person or several people use. A shared device can take one too. */
  device_seats: number;
  device_price: number;
  /** For shared devices only. */
  shared_seats: number;
  shared_price: number;
  work_seats: number;
  work_price: number;
  monthly_total: number;
  /** All devices with a seat, and how many of them are shared. */
  devices_used: number;
  shared_used: number;
  devices_waiting: number;
  shared_waiting: number;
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
  shared_seats: number;
  work_seats: number;
  state: "waiting" | "approved" | "declined";
};

export const waitingWords = (devices: number) =>
  devices === 1
    ? (["1 device is waiting for a seat.", "It captures nothing until a seat is free."] as const)
    : ([`${devices} devices are waiting for a seat.`, "They capture nothing until a seat is free."] as const);

type Counted = Pick<Subscription, "device_seats" | "shared_seats" | "devices_used" | "shared_used">;

/** A shared device takes a seat for shared devices. When those are full it has `moved` to one for monitored devices. */
export function seatsTaken({ shared_seats, devices_used, shared_used }: Counted) {
  const shared = Math.min(shared_used, shared_seats);
  return { monitored: devices_used - shared, shared, moved: shared_used - shared };
}

/** The line under "All Devices". */
export function usedWords(subscription: Counted & Pick<Subscription, "device_price" | "shared_price" | "currency">) {
  const { device_seats, shared_seats, devices_used, device_price, shared_price } = subscription;
  const [each, sharedEach] = [price(device_price, subscription), price(shared_price, subscription)];
  if (!shared_seats && shared_price === device_price)
    return `${devices_used} of ${device_seats} device seats used · ${each} per device however it is used, including a multi-user device used by several people`;
  const taken = seatsTaken(subscription);
  return [
    device_seats > 0 &&
      `${taken.monitored} of ${device_seats} monitored device seats used, ${each} each, also when several people use the device`,
    shared_seats > 0 && `${taken.shared} of ${shared_seats} shared device seats used, ${sharedEach} each`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** What the pop-up starts with: what is waiting, or else one of the kind that the company has. */
export function firstAsk({
  device_seats,
  devices_waiting,
  shared_waiting,
}: Pick<Subscription, "device_seats" | "devices_waiting" | "shared_waiting">) {
  if (devices_waiting) return { devices: devices_waiting - shared_waiting, shared: shared_waiting };
  return device_seats ? { devices: 1, shared: 0 } : { devices: 0, shared: 1 };
}

export const mostSeats = 10_000;

/** Reads one of the boxes. An empty one asks for nothing, and so does one that isn't there. */
export function seatsTyped(typed: FormData, name: "devices" | "shared" | "work") {
  const words = String(typed.get(name) ?? "").trim() || "0";
  const seats = /^\d{1,6}$/.test(words) ? Number(words) : NaN;
  return seats <= mostSeats ? seats : undefined;
}

/** What was asked for, such as "3 monitored device seats and 1 Work seat". */
export const askedWords = (typed: FormData) =>
  seatWords({
    device_seats: seatsTyped(typed, "devices") ?? 0,
    shared_seats: seatsTyped(typed, "shared"),
    work_seats: seatsTyped(typed, "work") ?? 0,
  });

export const price = (amount: number, { currency }: Pick<Subscription, "currency">) => money(amount, currency);
