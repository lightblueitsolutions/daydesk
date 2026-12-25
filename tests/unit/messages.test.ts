import { describe, expect, it } from "vitest";
import { alertName, alertText } from "@/modules/alerts/alerts";
import { messageEvents, type MessageEvent } from "@/modules/messages/events";
import { fill, listed, reasonWords, smsSize, unknownIn } from "@/modules/messages/wording";
import { adminEmail, emailFrom, pushFrom, type Waiting } from "@/modules/messages/written";
import { noticeWords, type BellNotice } from "@/modules/notices/bell";
import { ownWords, productWords } from "@/modules/words/words";

const at = "2026-12-22T09:32:00Z";
const waiting = (event: string, message: string | null, facts: object, more: Partial<Waiting> = {}): Waiting => ({
  id: "1",
  channel: "email",
  event,
  message,
  email: "omana@mail.test",
  name: "Omana",
  company: "Test Traders",
  zone: "Asia/Kolkata",
  words: [],
  facts: facts as Waiting["facts"],
  link: "/mon-home",
  at,
  wording: null,
  browsers: null,
  ...more,
});
const site = "http://site.test";

describe("the messages DayDesk sends", () => {
  const all = messageEvents(productWords);
  const wordings = all.flatMap((event) =>
    event.channels.map((channel) => ({ event, channel, wording: event.wording[channel]! })),
  );

  it.each(wordings.map((one) => [`${one.event.key} by ${one.channel}`, one] as const))(
    "%s has words that can be sent",
    (_name, { event, channel, wording }) => {
      expect(wording.body.trim()).not.toBe("");
      expect(unknownIn(event, wording)).toEqual([]);
      expect(wording.title === "").toBe(channel === "sms");
      if (channel === "push") {
        expect(wording.title.length).toBeLessThanOrEqual(50);
        expect(wording.body.length).toBeLessThanOrEqual(160);
      }
      if (channel === "email" && event.needs) expect(wording.body).toContain(`{{${event.needs}}}`);
    },
  );

  it("use the company's own words", () => {
    const own = ownWords([{ word: "task", singular: "Job", plural: "Jobs" }]);
    const assigned = (events: MessageEvent[]) => events.find(({ key }) => key === "task.assigned")!;
    expect(assigned(messageEvents(own)).name).toBe("Job assigned to you");
    expect(assigned(all).name).toBe("Task assigned to you");
  });
});

describe("placeholders", () => {
  it("are filled in once, so what someone typed is never read as a placeholder", () => {
    expect(fill("{{a}} and {{ b }}", { a: "{{b}}", b: "two" })).toBe("{{b}} and two");
  });
  it("leave no empty paragraph behind", () => {
    expect(fill("One. {{note}}\n\n{{note}}\n\nTwo", { note: "" })).toBe("One.\n\nTwo");
  });
  it("that an event doesn't have are named, each once", () => {
    const event = messageEvents(productWords).find(({ key }) => key === "task.assigned")!;
    const typed = { title: "{{task_name}} {{device_name}}", body: "{{Task}} {{ device_name }} {{user_name}} {{}}" };
    expect(unknownIn(event, typed)).toEqual(["device_name", "Task", ""]);
  });
  it("count towards the length of an SMS", () => {
    expect(smsSize("a".repeat(160))).toBe("160 characters · 1 SMS");
    expect(smsSize("a".repeat(161))).toBe("161 characters · 2 SMS");
    // Letters that a plain SMS can't hold make it shorter.
    expect(smsSize("₹".repeat(71))).toBe("71 characters · 2 SMS");
  });
});

const asked = { number: "SR-02", company: "Test Traders", device_seats: 1, shared_seats: 0, work_seats: 0 };
const late = { number: "INV-7", amount: 16500, currency: "INR", overdue_days: 4 };
const tried = { device: "DEV-020", approver: "40128338", sent_to: "Divya Nair", offline: null };

const emails: [string, string, object, string, string[]][] = [
  [
    "seat_waiting",
    "seat.limit_reached",
    { device: "DEV-004" },
    "DEV-004 is waiting for a seat",
    ["Test Traders has no free seat for it", "DEV-004 records nothing until a seat is free"],
  ],
  [
    "seats_approved",
    "seat.request_decided",
    asked,
    "Your seat request SR-02 is approved",
    ["You have 1 more monitored device seat from now.", "The invoice comes separately."],
  ],
  [
    "seats_declined",
    "seat.request_decided",
    { ...asked, device_seats: 0, work_seats: 4 },
    "Your seat request SR-02 was declined",
    ["Your request for 4 Work seats was declined, so nothing changed.", "contact DayDesk support"],
  ],
  [
    "invoice_reminder",
    "subscription.payment",
    { ...late, days_left: 3 },
    "Your DayDesk invoice INV-7 is 4 days overdue",
    ["₹16,500", "Pay within 3 days to avoid a lock. Everything works until then.", "send the payment reference"],
  ],
  [
    "invoice_reminder",
    "subscription.payment",
    { ...late, overdue_days: 1, days_left: 0 },
    "Your DayDesk invoice INV-7 is 1 day overdue",
    ["Pay today to avoid a lock."],
  ],
  [
    "account_locked",
    "subscription.payment",
    { ...late, overdue_days: 8, days_left: 0 },
    "DayDesk is locked for Test Traders",
    ["Invoice INV-7 for ₹16,500 is 8 days overdue", "Paying unlocks at once."],
  ],
  [
    "app_asked",
    "app.requested",
    { name: "Canva", kind: "app", who: "Divya Nair", device: "DEV-011", note: "For the poster" },
    "Divya Nair asks for Canva",
    ["Divya Nair on DEV-011 asks for Canva.", '"For the poster"', "Settings, Productivity Profiles"],
  ],
  [
    "app_asked",
    "app.requested",
    { name: "hotstar.com", kind: "site", device: "DEV-004" },
    "Someone asks for hotstar.com",
    ["Someone on DEV-004 asks for hotstar.com."],
  ],
  [
    "uninstall_tried",
    "uninstall.requested",
    tried,
    "Someone tried to remove DayDesk from DEV-020",
    ["at DEV-020 of Test Traders", "User ID 40128338.", "It stays on that device unless Divya Nair approves"],
  ],
  [
    "uninstall_tried",
    "uninstall.requested",
    { ...tried, approver: "", sent_to: null },
    "Someone tried to remove DayDesk from DEV-020",
    ["tried to remove DayDesk.", "It wasn't approved."],
  ],
  [
    "uninstall_tried",
    "uninstall.requested",
    { ...tried, sent_to: null, offline: "yes" },
    "Someone tried to remove DayDesk from DEV-020",
    ["The device was offline at that time"],
  ],
  [
    "two_factor_required",
    "security.2fa_required",
    { from: "2026-12-29T20:00:00Z" },
    "Set up two-factor sign-in for DayDesk by 30 Dec 2026",
    ["Test Traders"],
  ],
  [
    "alert_raised",
    "alert.raised",
    { type: "over_private", at: "2026-12-22T12:25:00Z", who: "Meera Pillai", detail: { minutes: 74, limit: 60 } },
    "Private time over limit: Meera Pillai",
    ["Private time 74 minutes (limit 60)", "22 Dec 2026, 17:55"],
  ],
  [
    "alert_raised",
    "alert.raised",
    { type: "failed_signins", at: "2026-12-22T03:44:00Z", device: "DEV-022", count: 3 },
    "Failed device sign-ins: DEV-022",
    ["3 failed sign-ins on DEV-022"],
  ],
  [
    "alerts_digest",
    "digest.alerts",
    {
      count: 2,
      alerts: [
        { type: "over_private", at: "2026-12-22T12:25:00Z", who: "Meera Pillai", detail: { minutes: 74, limit: 60 } },
        {
          type: "over_estimate",
          at: "2026-12-22T14:12:00Z",
          who: "Aditya Rao",
          task: "P004-TSK-019",
          detail: { estimate_min: 540 },
        },
      ],
    },
    "2 alerts today",
    [
      "22 Dec 17:55 · Private time over limit · Meera Pillai · Private time 74 minutes (limit 60)\n22 Dec 19:42 · Task over estimate · Aditya Rao",
      "P004-TSK-019",
    ],
  ],
  [
    "alerts_digest",
    "digest.alerts",
    { count: 60, alerts: [{ type: "tamper", at, device: "DEV-016", count: 1 }] },
    "60 alerts today",
    ["and 59 more"],
  ],
  [
    "day_summary",
    "digest.daily",
    { day: "2026-12-21", people: 28, worked_min: 9870, late: 1, alerts: 5 },
    "Your people on 21 Dec 2026",
    ["28", "164h 30m", "1 late start", "5 alerts"],
  ],
  ["report_ready", "report.scheduled", { name: "tasktime" }, "Task time is ready", []],
  ["export_ready", "export.ready", {}, "Your DayDesk export is ready", []],
  [
    "timesheet_decided",
    "timesheet.decided",
    { state: "returned", week: "2026-12-14", note: "Friday is missing" },
    "Your timesheet for 14–20 Dec was rejected",
    ["Friday is missing"],
  ],
  [
    "dispute_decided",
    "dispute.decided",
    { type: "long_idle", at, zone: "Asia/Kolkata", detail: { minutes: 40, limit: 30 }, state: "accepted" },
    "Your dispute was accepted",
    ["Your dispute about Long idle was accepted. Idle for 40 minutes (limit 30)."],
  ],
  [
    "mentioned",
    "comment.mentioned",
    { code: "P001-TSK-004", by: "Nikhil Das", words: "please check\nthis" },
    "Nikhil Das mentioned you on P001-TSK-004",
    ["please check"],
  ],
  [
    "over_budget",
    "project.over_budget",
    { code: "P002", name: "Diwali", budget_min: null, budget_amount: 50000, currency: "INR" },
    "P002 Diwali: all of ₹50,000 is used",
    ["all of ₹50,000 is used"],
  ],
  // The company wants to hear it earlier.
  [
    "over_budget",
    "project.over_budget",
    { code: "P002", name: "Diwali", budget_min: 600, budget_amount: null, currency: "INR", percent: 80 },
    "P002 Diwali: 80% of 10h is used",
    ["80% of 10h is used"],
  ],
];

describe("an email of the queue", () => {
  it.each(emails)("about %s (%s) says what happened", (event, message, facts, subject, parts) => {
    const email = emailFrom(waiting(event, message, facts), site);
    expect(email.to).toEqual({ email: "omana@mail.test", name: "Omana" });
    expect(email.subject).toBe(subject);
    expect(email.text).toMatch(/^Hello Omana,\n\n/);
    for (const part of parts) expect(email.text).toContain(part);
    expect(`${email.subject} ${email.text}`).not.toMatch(/undefined|null|NaN|\{\{|\n\n\n| \n/);
  });

  it("holds the company's own wording, on one line in the subject", () => {
    const wording = {
      title: "Look: {{comment}}",
      body: "{{user_name}} of {{company_name}}, {{date}} {{time}}: {{link}}",
    };
    const facts = { code: "P001-TSK-004", by: "Nikhil Das", words: "one\r\nBcc: two" };
    const email = emailFrom(
      waiting("mentioned", "comment.mentioned", facts, { wording, link: "/task-P001-TSK-004" }),
      site,
    );
    expect(email.subject).toBe("Look: one Bcc: two");
    expect(email.text).toBe("Omana of Test Traders, 22 Dec 2026 15:02: http://site.test/task-P001-TSK-004");
  });

  it("leads to the site that has the page on the live addresses", () => {
    const link = (path: string) =>
      emailFrom(
        waiting(
          "report_ready",
          "report.scheduled",
          { name: "x" },
          { link: path, wording: { title: "x", body: "{{link}}" } },
        ),
        "https://daydesk.in",
      ).text;
    expect(link("/task-P001-TSK-004")).toBe("https://work.daydesk.in/task-P001-TSK-004");
    expect(link("/mon-uninstall")).toBe("https://monitor.daydesk.in/mon-uninstall");
  });

  it("greets an outside address without a name", () => {
    expect(emailFrom(waiting("report_ready", "report.scheduled", { name: "x" }, { name: null }), site).text).toMatch(
      /^Hello,\n\n/,
    );
  });

  it("of an event that this version of the site doesn't know isn't made up", () => {
    expect(() => emailFrom(waiting("something_new", "alert.raised", {}), site)).toThrow("something_new");
  });
});

describe("an email to DayDesk's own admins", () => {
  it("asks for a decision about seats", () => {
    const email = adminEmail(
      waiting("seats_requested", null, { ...asked, device_seats: 3, shared_seats: 2, work_seats: 1 }),
    );
    expect(email.subject).toBe("Test Traders asks for more seats: SR-02");
    expect(email.text).toContain("asks for 3 monitored device seats, 2 shared device seats and 1 Work seat");
  });
  it("says that an update was stopped", () => {
    const email = adminEmail(waiting("rollout_stopped", null, { version: "0.3.0", bad: 2, given: 40 }));
    expect(email.subject).toBe("Update 0.3.0 was stopped");
    expect(email.text).toContain("2 of the 40 devices that were given version 0.3.0");
  });
});

describe("a message of the browser", () => {
  it("is short, and leads to its page", () => {
    const facts = { code: "P001-TSK-004", title: "Confirm shipping bill", due_on: null };
    const told = pushFrom(
      waiting("task_assigned", "task.assigned", facts, { channel: "push", link: "/task-P001-TSK-004" }),
      site,
    );
    expect(told).toEqual({
      title: "Task assigned to you",
      body: "P001-TSK-004 Confirm shipping bill",
      link: "http://site.test/task-P001-TSK-004",
      tag: "1",
    });
  });
  it("is cut when it is too long to be sent", () => {
    const facts = { code: "P1", by: "N", words: "अ".repeat(2000) };
    const told = pushFrom(waiting("mentioned", "comment.mentioned", facts, { channel: "push" }), site);
    expect(Buffer.byteLength(JSON.stringify(told))).toBeLessThan(3000);
  });
});

describe("an alert in words", () => {
  const say = (alert: object) => alertText(alert as never, productWords);
  it.each([
    [{ type: "over_break", detail: { over: "lunch", took: 62, policy: 45 } }, "Lunch break 62 minutes (policy 45)"],
    [{ type: "over_break", detail: { over: "total", took: 80, policy: 60 } }, "Breaks 80 minutes in all (policy 60)"],
    [{ type: "over_break", detail: { over: "short", took: 4, policy: 2 } }, "4 short breaks (policy 2)"],
    [{ type: "tamper", device: "DEV-016", count: 3 }, "The program on DEV-016 was stopped 3 times"],
    [{ type: "tamper", device: "DEV-016", count: 1 }, "The program on DEV-016 was stopped"],
    [{ type: "unmatched_account", device: "DEV-019" }, "A Windows account on DEV-019 isn't matched to anyone"],
    [{ type: "seat_waiting", device: "DEV-029" }, "DEV-029 waits for a seat and records nothing"],
    [{ type: "uninstall", device: "DEV-020", count: 1 }, "Someone tried to remove DayDesk from DEV-020"],
    [
      { type: "over_estimate", task: "P004-TSK-019", detail: { estimate_min: 540 } },
      "P004-TSK-019 is over its estimate of 9h",
    ],
  ])("%o", (alert, words) => expect(say(alert)).toBe(words));

  it("has a name of the company's own words", () => {
    expect(alertName("over_estimate", ownWords([{ word: "task", singular: "Job", plural: "Jobs" }]))).toBe(
      "Job over estimate",
    );
  });
});

describe("the bell", () => {
  const told = { timeZone: "Asia/Kolkata", now: new Date("2026-12-22T10:00:00Z"), words: productWords };
  const said = (event: string, facts: object) => {
    const notice = noticeWords(
      { id: "1", at, event, facts: facts as BellNotice["facts"], link: "/", seen: false },
      told,
    );
    return notice && [notice.title, notice.detail];
  };
  it.each([
    [
      "alert_raised",
      { type: "over_private", at, who: "Meera Pillai", detail: { minutes: 74, limit: 60 } },
      ["Private time over limit: Meera Pillai", "Private time 74 minutes (limit 60)"],
    ],
    [
      "two_factor_required",
      { from: "2026-12-29T20:00:00Z" },
      ["Set up two-factor sign-in", "Your role needs it by 30 Dec 2026"],
    ],
    ["seat_waiting", { device: "DEV-004" }, ["DEV-004 waits for a seat", "It records nothing until a seat is free"]],
    ["seats_approved", asked, ["Seat request SR-02 approved", "1 more monitored device seat"]],
    ["seats_declined", asked, ["Seat request SR-02 declined", "1 monitored device seat"]],
    [
      "invoice_reminder",
      { ...late, days_left: 3 },
      ["Invoice INV-7 is 4 days overdue", "Pay within 3 days to avoid a lock"],
    ],
    ["account_locked", { ...late, days_left: 0 }, ["DayDesk was locked", "Invoice INV-7 was 4 days overdue"]],
    [
      "task_due",
      { code: "P001-TSK-004", title: "Confirm", due_on: "2026-12-23" },
      ["Task due tomorrow: P001-TSK-004", "Confirm"],
    ],
    ["export_ready", {}, ["Your export is ready", "Open it to save the file"]],
    ["export_failed", {}, ["Couldn't make your export", "Open it and start again"]],
    ["report_ready", { name: "prints" }, ["Your report is ready", "Print jobs · open it within 24 hours"]],
    ["report_failed", { name: "prints" }, ["Couldn't make your report", "Print jobs · open it and ask again"]],
  ])("knows %s", (event, facts, words) => expect(said(event, facts)).toEqual(words));
});

describe("the delivery log", () => {
  it.each([
    ["no_answer", "email", "The email service didn't answer"],
    ["answered_500", "email", "The email service answered 500"],
    ["answered_413", "push", "The browser's service answered 413"],
    ["not_set_up", "sms", "SMS isn't set up yet"],
    ["not_set_up", "email", "Email isn't set up yet"],
    ["no_browser", "push", "No browser takes messages any more"],
    ["no_reader", "email", "The person left or has no email address any more"],
    ["no_mobile", "sms", "No mobile number in User Master"],
    ["no_template", "sms", "No approved DLT template ID"],
    ["too_late", "email", "It waited for 2 days"],
    ["made_up", "email", "Made-up address"],
    [null, "email", undefined],
  ] as const)("%s is said in words", (reason, channel, words) => expect(reasonWords(reason, channel)).toBe(words));

  it("counts the events that use a channel", () => {
    const events = [
      { key: "a", on: { push: true, email: false }, wording: {} },
      { key: "b", on: { email: true }, wording: {} },
    ];
    expect(listed(events)).toEqual({ push: 1, email: 1, sms: 0 });
  });
});
