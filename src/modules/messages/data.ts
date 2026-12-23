import "server-only";

import { asPerson, run } from "@/lib/database/clients";
import type { Channel } from "./events";
import type { EventSettings } from "./wording";

export type MessagesPage = { channels: Record<Channel, boolean>; events: EventSettings[] };
export const getMessages = async () => run<MessagesPage>(await asPerson(), "messages_page");

export const deliveriesOnAPage = 50;
export type Delivery = {
  at: string;
  event: string;
  /** The name of the rule that sent it. */
  name?: string | null;
  channel: Channel;
  to: string | null;
  result: "sent" | "failed" | "not_allowed" | "waiting" | "skipped";
  reason: string | null;
};
export const getDeliveries = async (page: number) =>
  run<{ found: number; rows: Delivery[] }>(await asPerson(), "deliveries_page", { page });

export type AlertDelivery = {
  type: string;
  send_to: ("manager" | "admin" | "super_admin")[];
  delivery: "instant" | "digest";
  is_on: boolean;
};
export const getNotifications = async () =>
  run<{ alerts: AlertDelivery[]; may_change_alerts: boolean; work_push: boolean }>(
    await asPerson(),
    "notifications_page",
  );

/** What a person chose for themselves. `browsers` are the marks of those that take messages. */
export type MyNotifications = { tasks: boolean; summary: boolean; may_have_summary: boolean; browsers: string[] };
export const getMyNotifications = async () => run<MyNotifications>(await asPerson(), "my_notifications");
