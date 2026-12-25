import type {
  AlertLine,
  AlertRule,
  AlertRulesPage,
  AlertsPage,
  Dispute,
  MyAlert,
  OpenAlert,
} from "@/modules/alerts/alerts";

const zone = "Asia/Kolkata";
const time = (day: number, clock: string) => `2026-12-${day}T${clock}:00+05:30`;
const alert = (type: string, day: number, clock: string, more: Partial<AlertLine>): AlertLine => ({
  id: `${type}-${day}-${clock}`,
  type,
  at: time(day, clock),
  zone,
  state: "new",
  delivery: "digest",
  silenced: false,
  ...more,
});

/** The prototype's alerts of the types that exist, with the facts that DayDesk keeps. */
const late = alert("late_login", 21, "09:52", {
  who: "Karthik Iyer",
  device: "DEV-008",
  state: "disputed",
  detail: { first_at: time(21, "09:52"), shift_from: time(21, "09:30"), grace: 15 },
});
const tried = alert("failed_signins", 21, "09:14", { device: "DEV-022", count: 3, delivery: "instant" });
const tampered = alert("tamper", 21, "12:02", {
  who: "Joseph Antony",
  device: "DEV-016",
  count: 3,
  delivery: "instant",
});
export const demoAlertLines = [
  alert("seat_waiting", 22, "10:58", { device: "DEV-029", delivery: "instant" }),
  alert("uninstall", 22, "10:12", { who: "Suresh Babu", device: "DEV-020", delivery: "instant" }),
  alert("over_estimate", 21, "19:42", {
    who: "Aditya Rao",
    device: "DEV-024",
    task: "P004-TSK-019",
    detail: { estimate_min: 540 },
  }),
  alert("over_private", 21, "17:55", { who: "Meera Pillai", device: "DEV-007", detail: { minutes: 74, limit: 60 } }),
  alert("long_idle", 21, "15:10", { who: "Lakshmi Menon", device: "DEV-014", detail: { minutes: 38, limit: 30 } }),
  alert("unproductive_apps", 21, "14:31", {
    who: "Karthik Iyer",
    device: "DEV-008",
    detail: { minutes: 26, limit: 20, name: "youtube.com" },
  }),
  alert("over_break", 21, "14:20", {
    who: "Fathima Noor",
    device: "DEV-010",
    detail: { over: "lunch", took: 62, policy: 45 },
  }),
  alert("unmatched_account", 21, "13:31", { device: "DEV-019", delivery: "instant" }),
  tampered,
  alert("late_login", 21, "10:41", {
    who: "Pooja Shetty",
    device: "DEV-018",
    detail: { first_at: time(21, "10:41"), shift_from: time(21, "10:00"), grace: 0 },
  }),
  tried,
  alert("device_silent", 19, "19:07", {
    who: "Rohan Kulkarni",
    device: "DEV-012",
    delivery: "instant",
    detail: { since: time(19, "18:52"), limit: 15 },
  }),
];
const dispute: Dispute = {
  id: "dispute",
  number: "DS-104",
  who: "Karthik Iyer",
  type: "late_login",
  comment: "I was at the buyer's office for a sample handover from 09:00. Visit note is in task P001-TSK-002.",
  state: "waiting",
};
const count = demoAlertLines.length;
const home = { id: "ho", name: "Head Office" };

export const demoAlerts: AlertsPage = {
  counts: { new: count, disputed: 1, resolved: 0, all: count + 1, disputes: 1 },
  alerts: demoAlertLines,
  disputes: [],
  open: null,
  silences: [],
  home,
  may_decide: true,
};
export const silencedAlerts: AlertsPage = {
  ...demoAlerts,
  silences: [home],
  alerts: demoAlertLines.map((one) => ({ ...one, silenced: ["late_login", "long_idle"].includes(one.type) })),
};
export const demoDisputes: AlertsPage = { ...demoAlerts, alerts: [], disputes: [dispute] };
export const oddDisputes: AlertsPage = {
  ...demoDisputes,
  disputes: [
    { ...dispute, id: "2", number: "DS-105", state: "rejected", comment: "x".repeat(300) },
    { ...dispute, id: "3", number: "DS-106", state: "accepted", type: "device_silent" },
  ],
  may_decide: false,
};
export const noAlerts: AlertsPage = {
  ...demoAlerts,
  counts: { new: 0, disputed: 0, resolved: 0, all: 0, disputes: 0 },
  alerts: [],
};

const opened = (one: AlertLine, more: Partial<OpenAlert>): AlertsPage => ({
  ...demoAlerts,
  open: {
    number: null,
    day: "2026-12-22",
    mode: null,
    own_mode: null,
    place: null,
    may_open_device: true,
    send_to: ["admin", "super_admin"],
    resolved_by: null,
    notes: [],
    ...one,
    ...more,
  },
});
const place = "Head Office › Sales";
export const oneAlert = opened(tampered, {
  number: "40128930",
  mode: "background",
  own_mode: true,
  place: "Head Office › Accounts",
  notes: [{ by: "Arjun Menon", at: time(22, "11:40"), text: "Asked the branch manager" }],
});
export const oneOfAPc = opened(tried, { place });
export const oneDisputed = opened(late, { number: "40128634", mode: "interactive", place, send_to: ["manager"] });
export const oneResolved = opened(
  { ...late, state: "resolved" },
  { number: "40128634", mode: "interactive", place, may_open_device: false, resolved_by: "Vikram Rao" },
);
export const oneToRead: AlertsPage = {
  ...opened(alert("over_budget", 21, "19:42", { project: "P001", detail: { by: "hours", percent: 100 } }), {}),
  may_decide: false,
};

const mine = (one: AlertLine, more: Partial<MyAlert> = {}): MyAlert => ({ ...one, dispute: null, ...more });
/** Karthik's own. */
export const demoMyAlerts = [
  mine(late, { dispute: { comment: dispute.comment, state: "waiting" } }),
  mine(demoAlertLines[5]!),
];
export const oddMyAlerts = [
  mine(late, { dispute: { comment: "y".repeat(300), state: "rejected" } }),
  mine(demoAlertLines[5]!, { state: "resolved", dispute: { comment: "It was a training video", state: "accepted" } }),
  mine(demoAlertLines[4]!, { state: "resolved" }),
];

const rule = (
  type: string,
  send_to: AlertRule["send_to"],
  delivery: AlertRule["delivery"],
  limits: [number, number, number] | [] = [],
): AlertRule => ({
  type,
  is_on: true,
  limit: limits[0] ?? null,
  lowest: limits[1] ?? null,
  highest: limits[2] ?? null,
  send_to,
  delivery,
});
export const demoAlertRules: AlertRulesPage = {
  may_change: true,
  private_limit: 60,
  rules: [
    rule("late_login", ["manager"], "digest"),
    rule("long_idle", ["manager"], "digest", [30, 10, 240]),
    rule("unproductive_apps", ["manager"], "digest", [20, 5, 480]),
    rule("failed_signins", ["admin", "super_admin"], "instant", [3, 2, 20]),
    rule("tamper", ["admin", "super_admin"], "instant"),
    rule("device_silent", ["admin"], "instant", [15, 5, 120]),
    rule("unmatched_account", ["admin"], "instant"),
    rule("possible_other_user", ["manager", "admin"], "instant"),
    rule("over_break", ["manager"], "digest"),
    rule("over_private", ["manager"], "digest"),
    rule("uninstall", ["super_admin", "admin"], "instant"),
    rule("over_estimate", ["manager"], "digest", [10, 0, 100]),
    rule("over_budget", ["manager", "admin"], "instant", [100, 50, 100]),
  ],
};
export const readAlertRules: AlertRulesPage = {
  ...demoAlertRules,
  may_change: false,
  rules: demoAlertRules.rules.map((one, place) => ({ ...one, is_on: place > 0 })),
};
