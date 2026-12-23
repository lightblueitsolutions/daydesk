import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import type { Subscription } from "./plan";

export const maySeeSubscription = (rights: string[]) => rights.includes("subscription.view");

/** The plan, the seats and the requests. Nothing for a company without a plan. */
export const getSubscription = async () => run<Subscription | null>(await asPerson(), "subscription");
