import type { Modules } from "@/modules/me/modules";
import type { Words } from "@/modules/words/words";

export const channels = ["push", "email", "sms"] as const;
export type Channel = (typeof channels)[number];
export const channelNames: Record<Channel, string> = { push: "Push notification", email: "Email", sms: "SMS" };

/** What a message is written for. A rule also has words for the person it is about. */
export type Message = Channel | "push_employee";
export const messageNames: Record<Message, string> = {
  ...channelNames,
  push_employee: "Push notification to the employee",
};
export const channelOf = (message: Message): Channel => (message === "push_employee" ? "push" : message);

/** `title` is the subject of an email. An SMS has none. */
export type Wording = { title: string; body: string };
export type EventType = "Monitoring" | "Work" | "People" | "Security" | "Rules";

export type MessageEvent = {
  key: string;
  type: EventType;
  name: string;
  about: string;
  /** What the words may hold in double braces. */
  placeholders: string[];
  /** The placeholder without which its email is useless. */
  needs?: string;
  /** Its email goes out whatever anyone switched off. */
  locked: boolean;
  channels: Message[];
  /** The words until the company writes its own. */
  wording: Partial<Record<Message, Wording>>;
  /** The number of the rule that sends it. */
  rule?: string;
};

const forAll = ["user_name", "company_name", "link", "date", "time"];

type Described = Omit<MessageEvent, "placeholders" | "channels" | "wording" | "locked"> & {
  extra?: string[];
  locked?: true;
  /** Without it the message is an email only. */
  push?: [title: string, body: string];
  /** The paragraphs between the greeting and the name of DayDesk. */
  email: [subject: string, ...paragraphs: string[]];
};

const open = "Open DayDesk: {{link}}";

/** Every event of 03-screens.md section 10.2, in the order of Template Master. The database has the same list; a test compares the two. */
const described = ({ task, project }: Words): Described[] => [
  {
    key: "security.2fa_required",
    type: "Security",
    name: "Two-factor turned on for your role",
    about: "Sent when a role starts needing two-factor sign-in.",
    locked: true,
    extra: ["last_day"],
    push: ["Set up two-factor sign-in", "Your role needs it by {{last_day}}. Set it up in My profile."],
    email: [
      "Set up two-factor sign-in for DayDesk by {{last_day}}",
      "{{company_name}} asks for a second step when you sign in, by {{last_day}}. Set it up in My profile. After that day DayDesk asks for it before it opens.",
      open,
    ],
  },
  {
    key: "security.2fa_reset",
    type: "Security",
    name: "Two-factor was reset",
    about: "Sent to the person whose two-factor was reset by an admin.",
    locked: true,
    extra: ["changed_by"],
    email: [
      "Your DayDesk two-factor was reset",
      "{{changed_by}} reset your two-factor sign-in, and you are signed out everywhere. Sign in with your password. DayDesk asks you to set two-factor up again if your role needs it.",
      "If you didn't ask for this, tell your company's Super Admin at once.",
    ],
  },
  {
    key: "security.backup_code_used",
    type: "Security",
    name: "A backup code was used",
    about: "Sent when someone signs in with a backup code.",
    locked: true,
    extra: ["codes_left"],
    email: [
      "A backup code opened your DayDesk account",
      "Someone signed in as you with one of your backup codes. You have {{codes_left}} left.",
      "If it wasn't you, change your password now and ask DayDesk support for help.",
    ],
  },
  {
    key: "signin.failed_web",
    type: "Security",
    name: "Wrong password 3 times",
    about: "Sent to the Super Admin after 3 wrong passwords on the website.",
    extra: ["employee_name"],
    email: [
      "Wrong password 3 times: {{employee_name}}",
      "Someone typed a wrong password for {{employee_name}} 3 times. The next try has to wait 15 minutes.",
      'If it wasn\'t {{employee_name}}, ask them to choose a new password with "Forgot password?" on the sign-in page.',
    ],
  },
  {
    key: "signin.code",
    type: "Security",
    name: "Sign-in code",
    about: "Sent when someone signs in with a code, or needs one as their second step.",
    locked: true,
    needs: "code",
    extra: ["code", "code_expiry"],
    email: [
      "DayDesk: your sign-in code is {{code}}",
      "Your code is {{code}}. It works once, for {{code_expiry}}. Never give it to anyone.",
      "If you didn't ask for it, you can ignore this email.",
    ],
  },
  {
    key: "user.invited",
    type: "People",
    name: "Invitation to DayDesk",
    about: "Sent when someone gets a sign-in.",
    locked: true,
    needs: "link",
    extra: ["code_expiry"],
    email: [
      "{{company_name}}: your DayDesk invitation",
      "{{company_name}} uses DayDesk for work and for monitoring its devices. Open this link to choose your username and password:",
      "{{link}}",
      "The link works once, for {{code_expiry}}. Never give it to anyone.",
      "If your computer is monitored, a notice on it tells you so, and what is recorded.",
    ],
  },
  {
    key: "password.reset_requested",
    type: "People",
    name: "Password reset code",
    about: "Sent when someone asks to reset their password.",
    locked: true,
    needs: "code",
    extra: ["code", "code_expiry"],
    email: [
      "DayDesk: your reset code is {{code}}",
      "Your code is {{code}}. It works once, for {{code_expiry}}. Never give it to anyone.",
      "If you didn't ask for it, you can ignore this email.",
    ],
  },
  {
    key: "alert.raised",
    type: "Monitoring",
    name: "Alert raised",
    about:
      "Sent to the roles set in Notifications when an alert is raised. A Manager hears about the people who report to them.",
    extra: ["employee_name", "alert_name", "what_happened", "device_name"],
    push: ["{{alert_name}}: {{employee_name}}", "{{what_happened}} · {{time}}"],
    email: [
      "{{alert_name}}: {{employee_name}}",
      "{{what_happened}}.",
      "{{date}}, {{time}}",
      "Open it in DayDesk: {{link}}",
    ],
  },
  {
    key: "digest.alerts",
    type: "Monitoring",
    name: "Alerts of the day",
    about: "One email at 18:00 with the alerts that aren't urgent.",
    extra: ["alerts_count", "alert_list"],
    email: ["{{alerts_count}} today", "{{alert_list}}", open],
  },
  {
    key: "uninstall.requested",
    type: "Monitoring",
    name: "Request to remove DayDesk from a device",
    about: "Sent to admins when someone tries to remove DayDesk from a device.",
    extra: ["device_name", "what_happened"],
    push: ["Uninstall attempt on {{device_name}}", "Open DayDesk to see who asked and whether it was approved."],
    email: [
      "Someone tried to remove DayDesk from {{device_name}}",
      "{{what_happened}}",
      "Every attempt is listed under Monitor, Uninstall requests: {{link}}",
    ],
  },
  {
    key: "uninstall.code",
    type: "Monitoring",
    name: "Uninstall approval code",
    about: "Sent to the approver whose User ID was typed at the device.",
    locked: true,
    needs: "code",
    extra: ["device_name", "code", "code_expiry"],
    email: [
      "DayDesk: your uninstall code is {{code}}",
      "Someone at {{device_name}} of {{company_name}} wants to remove DayDesk from that device, and typed your User ID.",
      "If you agree, tell them this code, or enter it yourself under Monitor, Uninstall requests: {{code}}. It works once, for {{code_expiry}}.",
      "If you don't agree, do nothing. DayDesk then stays on that device.",
    ],
  },
  {
    key: "digest.daily",
    type: "Monitoring",
    name: "Daily summary",
    about: "Morning email with yesterday's worked time, alerts and late starts for the people you can see.",
    extra: ["people_count", "worked_time", "late_starts", "alerts_count"],
    email: [
      "Your people on {{date}}",
      "People who worked: {{people_count}}\nWorked time: {{worked_time}}\n{{late_starts}}\n{{alerts_count}}",
      open,
      "You switched this email on in My profile, and can switch it off there.",
    ],
  },
  {
    key: "dispute.decided",
    type: "Monitoring",
    name: "Your dispute was accepted or rejected",
    about: "Sent to the person who disputed an alert. Never to someone in Background mode.",
    extra: ["alert_name", "decision", "reply"],
    push: ["Dispute {{decision}}", "{{alert_name}}. {{reply}}"],
    email: ["Your dispute was {{decision}}", "Your dispute about {{alert_name}} was {{decision}}. {{reply}}", open],
  },
  {
    key: "seat.limit_reached",
    type: "People",
    name: "All seats are used",
    about: "Sent to the Super Admin when a device waits for a seat.",
    extra: ["device_name"],
    push: ["{{device_name}} waits for a seat", "It records nothing until a seat is free."],
    email: [
      "{{device_name}} is waiting for a seat",
      "{{company_name}} has no free seat for it, so {{device_name}} records nothing until a seat is free.",
      "To add seats, open Settings, then Subscription, and press Request seats: {{link}}",
    ],
  },
  {
    key: "seat.request_decided",
    type: "People",
    name: "Seat request decided",
    about: "Sent to the Super Admin when DayDesk approves or declines more seats.",
    extra: ["request_number", "decision", "what_happened"],
    push: ["Seat request {{request_number}} {{decision}}", "{{what_happened}}"],
    email: ["Your seat request {{request_number}} {{decision}}", "{{what_happened}}", open],
  },
  {
    key: "subscription.payment",
    type: "People",
    name: "Payment reminder and lock",
    about: "Sent to the Super Admin when an invoice is overdue.",
    locked: true,
    extra: ["summary", "what_happened", "invoice_number"],
    push: ["Invoice {{invoice_number}}", "{{summary}}"],
    email: [
      "{{summary}}",
      "{{what_happened}}",
      "If you have already paid, send the payment reference to DayDesk support.",
    ],
  },
  {
    key: "export.ready",
    type: "People",
    name: "Data export ready",
    about: "Sent to the Super Admin when the file with the company's data can be saved.",
    push: ["Your export is ready", "Open DayDesk to save the file."],
    email: ["Your DayDesk export is ready", "The file is ready. Sign in to save it: {{link}}"],
  },
  {
    key: "report.scheduled",
    type: "Monitoring",
    name: "Scheduled report",
    about: "Sent to the people chosen in the report's schedule. It holds a link, never the report itself.",
    extra: ["report_name"],
    email: ["{{report_name}} is ready", "The report {{report_name}} is ready. Open it here: {{link}}"],
  },
  {
    key: "task.assigned",
    type: "Work",
    name: `${task.One} assigned to you`,
    about: `Sent when someone gives you a ${task.one}.`,
    extra: ["task_name"],
    push: [`${task.One} assigned to you`, "{{task_name}}"],
    email: [`${task.One} assigned to you: {{task_name}}`, "You have something new to do: {{task_name}}.", open],
  },
  {
    key: "comment.mentioned",
    type: "Work",
    name: "You were mentioned in a comment",
    about: "Sent when someone writes your name after an @.",
    extra: ["task_name", "employee_name", "comment"],
    push: ["{{employee_name}} on {{task_name}}", "{{comment}}"],
    email: [
      "{{employee_name}} mentioned you on {{task_name}}",
      "{{employee_name}} wrote on {{task_name}}:",
      "{{comment}}",
      open,
    ],
  },
  {
    key: "task.due_soon",
    type: "Work",
    name: `${task.One} due tomorrow`,
    about: `Sent the day before a ${task.one} is due.`,
    extra: ["task_name"],
    push: [`${task.One} due tomorrow`, "{{task_name}}"],
    email: ["Due tomorrow: {{task_name}}", "{{task_name}} is due tomorrow.", open],
  },
  {
    key: "task.over_estimate",
    type: "Work",
    name: `${task.One} passed its estimate`,
    about: `Sent to the reporting manager when the time on a ${task.one} passes its estimate.`,
    extra: ["task_name", "estimate"],
    push: [`${task.One} over its estimate`, "{{task_name}} · estimate {{estimate}}"],
    email: [
      "{{task_name}} is over its estimate",
      "The time on {{task_name}} passed its estimate of {{estimate}}.",
      open,
    ],
  },
  {
    key: "project.over_budget",
    type: "Work",
    name: `${project.One} budget used`,
    about: `Sent to those who run a ${project.one} when its budget is used up, or the part of it that Alert Rules says.`,
    extra: ["project_name", "budget"],
    push: [`${project.One} budget used`, "{{project_name}} · {{budget}} is used"],
    email: ["{{project_name}}: {{budget}} is used", "Of the budget of {{project_name}}, {{budget}} is used.", open],
  },
  {
    key: "timesheet.submitted",
    type: "Work",
    name: "Timesheet waiting for approval",
    about: "Sent to the approver when a timesheet is submitted.",
    extra: ["employee_name", "week"],
    push: ["Timesheet to approve", "{{employee_name}} · week {{week}}"],
    email: ["Timesheet to approve: {{employee_name}}", "{{employee_name}} sent the timesheet for {{week}}.", open],
  },
  {
    key: "timesheet.decided",
    type: "Work",
    name: "Timesheet approved or rejected",
    about: "Sent to the employee when their timesheet is approved or rejected.",
    extra: ["week", "decision", "note"],
    push: ["Timesheet {{decision}}", "Week {{week}} {{note}}"],
    email: [
      "Your timesheet for {{week}} was {{decision}}",
      "Your timesheet for {{week}} was {{decision}}.",
      "{{note}}",
      open,
    ],
  },
  {
    key: "app.requested",
    type: "Monitoring",
    name: "Someone asks for an app or website",
    about:
      "Sent to those who may change productivity profiles, when someone asks for something that a rule holds back.",
    extra: ["employee_name", "device_name", "app_name", "note"],
    push: ["Asked for: {{app_name}}", "{{employee_name}} on {{device_name}}. {{note}}"],
    email: [
      "{{employee_name}} asks for {{app_name}}",
      "{{employee_name}} on {{device_name}} asks for {{app_name}}. A rule holds it back, because it isn't on the productivity profile there.",
      "{{note}}",
      "Allow or decline it under Settings, Productivity Profiles: {{link}}",
    ],
  },
];

export const messageEvents = (words: Words): MessageEvent[] =>
  described(words).map(({ extra = [], locked = false, push, email: [subject, ...paragraphs], ...event }) => ({
    ...event,
    locked,
    placeholders: [...forAll, ...extra],
    channels: push ? [...channels] : ["email"],
    wording: {
      email: { title: subject, body: letter(paragraphs) },
      ...(push && {
        push: { title: push[0], body: push[1] },
        sms: { title: "", body: `${event.name}. Details: {{link}}` },
      }),
    },
  }));

/** What the database calls the messages of every rule. The words of each rule are kept under its number. */
export const ruleMessages = ["rule.fired", "rule.reminder"];
export const rulePlaceholders = [
  "employee_name",
  "display_name",
  "employee_id",
  "manager_name",
  "device_name",
  "location_name",
  "area_name",
  "rule_name",
  "what_happened",
  "time",
  "date",
  "link",
  "company_name",
  "user_name",
];

/** What a rule sends until the company writes its own words (03-screens.md section 10.4). */
export const ruleWording: Record<Message, Wording> = {
  push: { title: "{{rule_name}}", body: "{{display_name}} {{what_happened}} on {{device_name}} at {{time}}." },
  email: {
    title: "Rule alert: {{rule_name}} · {{display_name}}",
    body: [
      "Hello {{user_name}},",
      "{{employee_name}} ({{employee_id}}) {{what_happened}} on {{device_name}} at {{location_name}}, {{date}} {{time}}.",
      "Open it in DayDesk: {{link}}",
      "{{company_name}}",
    ].join("\n\n"),
  },
  sms: { title: "", body: "{{rule_name}}: {{display_name}} {{what_happened}} on {{device_name}} at {{time}}." },
  push_employee: {
    title: "A reminder from {{company_name}}",
    body: "Please keep to the work policy on this computer. Tap to see the rule.",
  },
};

/** A rule that tells someone, as an event of Template Master. */
export const ruleEvent = ({ key, name }: { key: string; name: string }): MessageEvent => {
  const rule = key.slice("rule.".length);
  return {
    key,
    rule,
    type: "Rules",
    name: `Rule: ${name}`,
    about: `Sent when rule ${rule} fires. Who gets it is set in the rule. Messages never contain screenshots, recordings or screen text; they link to DayDesk.`,
    placeholders: rulePlaceholders,
    locked: false,
    channels: [...channels, "push_employee"],
    wording: ruleWording,
  };
};

/** The daily summary and the scheduled reports are about Work where that is all there is. */
export const typeFor = ({ type }: MessageEvent, has: Modules): EventType =>
  type === "Monitoring" && !has.monitoring ? "Work" : type;

/** How every email of DayDesk begins and ends. */
export const letter = (paragraphs: string[]) => ["Hello {{user_name}},", ...paragraphs, "DayDesk"].join("\n\n");

/** For everyone else who needs a code when they sign in. The company's own words for a sign-in code replace it. */
export const secondStepWording: Wording = {
  title: "DayDesk: your two-factor code is {{code}}",
  body: letter([
    "Your code is {{code}}. It works once, for {{code_expiry}}. Never give it to anyone.",
    "If you didn't ask for it, you can ignore this email.",
  ]),
};

/** What the preview puts in place of the placeholders. */
export const sampleValues = ({ task }: Words, { monitoring }: Modules): Record<string, string> => ({
  user_name: "Meera",
  company_name: "Your company",
  link: monitoring ? "https://monitor.daydesk.in/mon-home" : "https://work.daydesk.in/work-home",
  date: "21 Dec 2026",
  time: "15:02",
  employee_name: "Karthik Iyer",
  device_name: "DEV-011",
  alert_name: "Over break",
  what_happened: "Lunch break 62 minutes (policy 45)",
  task_name: `P001-TSK-004 Confirm shipping bill`,
  estimate: "9h",
  week: "14–20 Dec",
  note: "",
  comment: `Please finish this ${task.one} today`,
  project_name: "P001 Spring order",
  budget: "all of 120h",
  code: "482913",
  code_expiry: "10 minutes",
  codes_left: "7",
  changed_by: "Arjun Menon",
  last_day: "30 Dec 2026",
  alerts_count: "3 alerts",
  alert_list: monitoring
    ? "21 Dec 14:20 · Over break · Fathima Beevi · Lunch break 62 minutes (policy 45)"
    : `21 Dec 14:20 · ${task.One} over estimate · Fathima Beevi · P001-TSK-004 Confirm shipping bill is over its estimate of 9h`,
  people_count: "28",
  worked_time: "164h 30m",
  late_starts: "2 late starts",
  decision: "approved",
  reply: "Idle for 40 minutes (limit 30).",
  request_number: "SR-01",
  summary: "Your DayDesk invoice INV-7 is 4 days overdue",
  invoice_number: "INV-7",
  report_name: monitoring ? "Attendance" : "Timesheets",
  app_name: "Canva",
  display_name: "Karthik · DEX-0110",
  employee_id: "DEX-0110",
  manager_name: "Rahul Nair",
  location_name: "Head Office",
  area_name: "Sales",
});

/** The same for a rule, which only a company with Monitoring has. */
export const ruleSamples = (words: Words, rule: string) => ({
  ...sampleValues(words, { monitoring: true, work: true }),
  rule_name: rule,
  what_happened: "used Category: Shopping for 2 min",
});
