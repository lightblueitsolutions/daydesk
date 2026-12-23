import type { Subscription } from "@/modules/subscription/plan";

/** The prototype's plan and its two seat requests. */
export const demoSubscription: Subscription = {
  plan: "both",
  currency: "INR",
  discount_percent: 0,
  pc_seats: 27,
  pc_price: 500,
  work_seats: 30,
  work_price: 100,
  monthly_total: 16_500,
  pcs_used: 29,
  pcs_waiting: 1,
  work_used: 29,
  paid_until: "2026-12-31",
  overdue: false,
  requests: [
    {
      number: "SR-07",
      at: "2026-12-22T11:05:00+05:30",
      by: "Arjun Menon",
      pc_seats: 3,
      work_seats: 0,
      state: "waiting",
    },
    {
      number: "SR-06",
      at: "2026-12-02T10:00:00+05:30",
      by: "Arjun Menon",
      pc_seats: 5,
      work_seats: 4,
      state: "approved",
    },
  ],
};
