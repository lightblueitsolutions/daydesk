# docs/00-brief.md

Changelog: v4 (16 Dec 2026): pilot start moved from 1 Jan 2027 to April 2027 (owner, 16 Dec 2026); exact day [inferred — confirm]: 1 Apr 2027. Date risk in 8.3 rewritten. Nothing else changed. Approved by the owner, 16 Dec 2026.
Earlier: v3 (16 Dec 2026): approved by the owner; inferred lines in sections 1, 3, 4 and 6 confirmed by that approval.
Earlier: v2 (16 Dec 2026): task Pause settled (it stops only the task timer; worked time and productivity still come from monitoring); open question O-3 closed.

| | |
|---|---|
| Product | DayDesk (DD) |
| Document | Product Brief (one-pager) |
| Version | 4 |
| Date | 16 Dec 2026 |
| SaaS standard followed | v8.0 (16 Dec 2026) |
| Status | Approved by the owner, 16 Dec 2026 (v4) |
| Owner rule | Never mention the owning company |

Source: the old project's export (16 Dec 2026) plus the owner's answers in this thread (16 Dec 2026). Anything marked **[inferred — confirm]** was not stated directly by the owner.

## 1. The problem

Businesses with staff in offices, staff working from home, and shared PCs across several locations cannot see what each work PC is used for, or whether staff are following company policy, unless a manager is physically there. Time logged on tasks is also never checked against what was actually done on the PC. (Built from the owner's words in the old project; confirmed at approval.)

## 2. Who pays and who uses it

1. **Buyer (pays):** businesses in any industry, India first, with office staff, work-from-home staff and shared PCs across one or more locations. Built for up to 5,000 monitored employees per customer and 1,000 customers.
2. **Daily users:**
   - Managers: check yesterday's team summary, live screen, idle and productivity status, alerts, and task progress.
   - Employees: use the Work site for their tasks, task timer and pause. In Interactive mode they also see a short summary of their own day.
   - The customer's Super Admin and Admins: set up locations, teams, users, PCs, rules and retention.
   - Product Admins (DayDesk's own team): create customers, set plans, prices and seats, mark invoices paid.

## 3. What they use today and what it costs

Nothing, or a competitor monitoring tool. For example, Time Champ's top plan (the only one listing live video) is US$13.90 per user per month on annual billing (source: timechamp.io pricing article, read 16 Dec 2026). Confirmed at approval.

## 4. Three must-have outcomes

1. Every user's tasks are tracked and reported, so the business knows what work was done and how long it took.
2. Managers can see, without being on site, what each employee's screen shows, whether they are idle, and their productivity status.
3. Time spent on a task is checked against the actual activity on the PC.

(Outcomes 1 and 2 are the owner's words, 16 Dec 2026. Outcome 3 comes from the old project's decision that reconciliation is "the major part"; confirmed at approval.)

## 5. What version 1 will NOT do

One version is built with every approved feature (owner decision, 16 Dec 2026). These are out:

1. No payroll, pay runs or cost-of-time calculations.
2. No reading of email content or chat-app content (Slack, Teams, messengers).
3. No recording of the actual keys typed. Only keystroke and click counts are kept.
4. No microphone, room sound or webcam.
5. No manager mobile app. The web app works in phone browsers, but live view and screenshots are computer-only.
6. No self-serve sign-up, free trial or payment gateway. Customers pay by invoice and bank transfer.
7. No client login, and no Google or Microsoft user sync.

## 6. Price

Excluding GST (confirmed at approval).

| Plan | Price | Charged per |
|---|---|---|
| Monitoring | ₹750 per month | monitored PC (same price for Background and Interactive mode) |
| Work | ₹150 per month | user with a Work login |
| Both | about ₹900 per month for one employee on one PC | ₹750 per PC + ₹150 per Work user |

1. List prices and per-customer custom prices are set in the Product Admin console, never in code.
2. Yearly discount: not decided (open question O-1).
3. Monitoring-to-task matching needs both plans.

## 7. Pilot and testing

1. **Alpha testing (bot pilot: bots acting as a fake customer's staff on staging):** Grokbot, with a made-up company "Demo Exports Private Limited".
2. **Beta / UAT (real pilot: real staff using it daily):** the pilot client. **Pilot start: April 2027** (owner, 16 Dec 2026; moved from 1 Jan 2027). Working date 1 Apr 2027 **[inferred — confirm]**. The owner allows a later date if the stages need it.

## 8. Key decisions and risks carried from the old project

1. **Monitoring modes:** Background (the employee sees nothing) and Interactive (the employee knows they are monitored and sees a limited summary of their own day). "Private time" exists only in Interactive mode, and pauses all capture while it is on.
2. **Legal basis:** DPDP Act 2023, Section 7(i), legitimate use for employment purposes. No employee consent or notice screen. Each customer confirms its lawful basis in writing when it is set up. Recorded as "§1.1 met under DPDP Section 7(i)". **Risk accepted by the owner:** no lawyer's opinion. Courts haven't tested Section 7(i) for broad monitoring, and notice duties under the DPDP Rules start on 13 May 2027.
3. **Date risk (updated v4):** pilot start in April 2027 gives about 15 weeks for Stages 2 to 9 and alpha testing, instead of 16 days. The plan no longer needs shortcuts; the release plan (Stage 6) is written to this date.
4. **Task timer and Pause (owner, 16 Dec 2026):** productivity is measured only from monitoring (Background or Interactive). Separately, employees start a timer on the task they are doing. Only one task can run at a time, a running-task bar shows it, and Pause stops that task's timer (for example, at lunch). Pause changes task time only. It does not change worked time or productivity, which keep following the monitoring rules.
5. **Publisher name risk (Stage 3):** a code-signed Windows installer shows the legal publisher name. This may conflict with the owner rule. **[inferred — confirm in Feasibility]**

## 9. Open questions

| # | Question | Why it matters | Blocks build | Who answers | Raised |
|---|---|---|---|---|---|
| O-1 | Yearly discount percentage | Needed for quotes and invoices | No | Owner | 16 Dec 2026 |
| O-2 | Success measures (KPIs) for the product | Tells us at the pilot whether DayDesk works | No | Owner | 16 Dec 2026 |
| O-4 | Is daydesk.in owned or bought? Plus trademark check | Brand and addresses | No | Owner | 16 Dec 2026 |
