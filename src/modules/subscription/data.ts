import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import type { Subscription } from "./plan";

export const maySeeSubscription = (rights: string[]) => rights.includes("subscription.view");

/** The plan, the seats and the requests. Nothing for a company without a plan. */
export async function getSubscription() {
  const plan = await run<Subscription | null>(await asPerson(), "subscription");
  if (!plan) return null;
  // For the minutes in which the database doesn't know of seats for shared devices yet.
  const untold = { shared_seats: 0, shared_price: plan.device_price, shared_used: 0, shared_waiting: 0 };
  return {
    ...untold,
    ...plan,
    requests: plan.requests.map((asked) => ({ ...asked, shared_seats: asked.shared_seats ?? 0 })),
  };
}
