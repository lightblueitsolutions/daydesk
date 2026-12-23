import { afterEach, describe, expect, it, vi } from "vitest";
import { queuedEmail, type Queued } from "@/modules/notices/emails";
import { sendWaitingEmails } from "@/modules/notices/send";
import { captureException } from "@sentry/nextjs";

const run = vi.hoisted(() => vi.fn());
vi.mock("@/lib/database/clients", () => ({ asServer: () => "server", run }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const asked = { id: "1", email: "omana@mail.test", name: "Omana", company: "Test Traders" };
const late = { number: "INV-7", amount: 16500, currency: "INR", overdue_days: 4 };

const cases: [Queued["event"], Record<string, unknown>, string, string[]][] = [
  [
    "seat_waiting",
    { pc: "PC-004" },
    "PC-004 is waiting for a seat",
    ["All the PC seats that Test Traders pays for are in use", "records nothing until a seat is free"],
  ],
  [
    "seats_requested",
    { number: "SR-02", company: "Test Traders", pc_seats: 3, work_seats: 1 },
    "Test Traders asks for more seats: SR-02",
    ["asks for 3 PC seats and 1 Work seat"],
  ],
  [
    "seats_approved",
    { number: "SR-02", pc_seats: 1, work_seats: 0 },
    "Your seat request SR-02 is approved",
    ["You have 1 more PC seat from now.", "The invoice comes separately."],
  ],
  [
    "seats_declined",
    { number: "SR-02", pc_seats: 0, work_seats: 4 },
    "Your seat request SR-02 was declined",
    ["Your request for 4 Work seats was declined, so nothing changed."],
  ],
  [
    "invoice_reminder",
    { ...late, days_left: 3 },
    "Your DayDesk invoice INV-7 is 4 days overdue",
    ["₹16,500", "Pay within 3 days to avoid a lock. Everything works until then."],
  ],
  [
    "invoice_reminder",
    { ...late, overdue_days: 1, days_left: 0 },
    "Your DayDesk invoice INV-7 is 1 day overdue",
    ["Pay today to avoid a lock."],
  ],
  [
    "account_locked",
    { ...late, overdue_days: 8, days_left: 0 },
    "DayDesk is locked for Test Traders",
    ["Invoice INV-7 for ₹16,500 is 8 days overdue", "Paying unlocks at once."],
  ],
  [
    "rollout_stopped",
    { version: "0.3.0", bad: 2, given: 40 },
    "Update 0.3.0 was stopped",
    ["2 of the 40 PCs that were given version 0.3.0"],
  ],
  [
    "uninstall_tried",
    { pc: "PC-020", approver: "40128338", sent_to: "Divya Nair", offline: null },
    "Someone tried to remove DayDesk from PC-020",
    ["at PC-020 of Test Traders", "User ID 40128338.", "It stays on that PC unless Divya Nair approves"],
  ],
  [
    "uninstall_tried",
    { pc: "PC-020", approver: "", sent_to: null, offline: null },
    "Someone tried to remove DayDesk from PC-020",
    ["tried to remove DayDesk.", "It wasn't approved."],
  ],
  [
    "uninstall_tried",
    { pc: "PC-020", approver: "40128338", sent_to: null, offline: "yes" },
    "Someone tried to remove DayDesk from PC-020",
    ["The PC was offline at that time"],
  ],
];

it.each(cases)("%s says what happened and what to do", (event, facts, subject, parts) => {
  const email = queuedEmail({ ...asked, event, facts });
  expect(email.to).toEqual({ email: "omana@mail.test", name: "Omana" });
  expect(email.subject).toBe(subject);
  expect(email.text).toMatch(/^Hello Omana,\n\n/);
  for (const part of parts) expect(email.text).toContain(part);
  expect(email.text).not.toMatch(/undefined|null|NaN/);
});

describe("the emails that wait", () => {
  const approved = { ...asked, event: "seats_approved", facts: { number: "SR-02", pc_seats: 1, work_seats: 0 } };
  const sent = () => run.mock.calls.filter(([, name]) => name === "email_sent").map(([, , values]) => values.email);

  it("stay where they are while the email account isn't set up", async () => {
    vi.stubEnv("ZOHO_CPAAS_EMAIL_KEY", "");
    await sendWaitingEmails();
    expect(run).not.toHaveBeenCalled();
  });

  it("are marked one by one, so one that fails doesn't hold up or repeat the others", async () => {
    vi.stubEnv("EMAIL_API_URL", "https://mail.test/v1.1/email");
    vi.stubEnv("EMAIL_FROM", "DayDesk <hello@daydesk.test>");
    vi.stubEnv("ZOHO_CPAAS_EMAIL_KEY", "stand-in");
    run.mockImplementation(async (_server, name) =>
      name === "emails_take"
        ? [
            { ...approved, id: "1", email: "bad@mail.test" },
            { ...approved, id: "2" },
          ]
        : null,
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_address, { body }) => new Response("", { status: String(body).includes("bad@") ? 500 : 200 })),
    );
    await sendWaitingEmails();
    expect(sent()).toEqual(["2"]);
    const [[error, about]] = vi.mocked(captureException).mock.calls as [[Error, unknown]];
    expect(`${error.message} ${JSON.stringify(about)}`).not.toMatch(/bad@|Omana/);
  });
});
