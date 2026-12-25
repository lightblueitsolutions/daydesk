import type { Subscription } from "@/modules/subscription/plan";

/** The prototype's plan and its two seat requests. */
export const demoSubscription: Subscription = {
  plan: "both",
  currency: "INR",
  discount_percent: 0,
  device_seats: 26,
  device_price: 500,
  shared_seats: 3,
  shared_price: 300,
  work_seats: 30,
  work_price: 100,
  monthly_total: 16_900,
  devices_used: 29,
  shared_used: 3,
  devices_waiting: 1,
  shared_waiting: 1,
  work_used: 29,
  paid_until: "2026-12-31",
  overdue: false,
  requests: [
    {
      number: "SR-07",
      at: "2026-12-22T11:05:00+05:30",
      by: "Arjun Menon",
      device_seats: 3,
      shared_seats: 0,
      work_seats: 0,
      state: "waiting",
    },
    {
      number: "SR-06",
      at: "2026-12-02T10:00:00+05:30",
      by: "Arjun Menon",
      device_seats: 5,
      shared_seats: 0,
      work_seats: 4,
      state: "approved",
    },
  ],
};
