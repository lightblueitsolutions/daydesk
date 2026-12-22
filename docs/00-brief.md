# docs/00-brief.md

Changelog: v5 (23 Dec 2026): public edition. Some details are kept privately by the owner; nothing the build follows was removed.

| | |
|---|---|
| Product | DayDesk (DD) |
| Document | Product Brief (one-pager) |
| Version | 5 |
| Date | 23 Dec 2026 |
| SaaS standard followed | v8.1 |
| Status | Approved by the owner, 16 Dec 2026 |

## 1. The problem

Businesses with staff in offices, staff working from home, and shared PCs across several locations cannot see what each work PC is used for, or whether staff are following company policy, unless a manager is physically there. Time logged on tasks is also never checked against what was actually done on the PC.

## 2. Who uses it

1. **Customers:** businesses in any industry, India first, with office staff, work-from-home staff and shared PCs across one or more locations. Built for up to 5,000 monitored employees per customer and 1,000 customers.
2. **Daily users:**
   - Managers: check yesterday's team summary, live screen, idle and productivity status, alerts, and task progress.
   - Employees: use the Work site for their tasks, task timer and pause. In Interactive mode they also see a short summary of their own day.
   - The customer's Super Admin and Admins: set up locations, teams, users, PCs, rules and retention.
   - Product Admins (DayDesk's own team): create customers, set plans, prices and seats, mark invoices paid.

## 3. Not in this copy

Kept privately by the owner. The build needs nothing from it.

## 4. Three must-have outcomes

1. Every user's tasks are tracked and reported, so the business knows what work was done and how long it took.
2. Managers can see, without being on site, what each employee's screen shows, whether they are idle, and their productivity status.
3. Time spent on a task is checked against the actual activity on the PC.

## 5. What version 1 will NOT do

One version is built with every approved feature. These are out:

1. No payroll, pay runs or cost-of-time calculations.
2. No reading of email content or chat-app content (Slack, Teams, messengers).
3. No recording of the actual keys typed. Only keystroke and click counts are kept.
4. No microphone, room sound or webcam.
5. No manager mobile app. The web app works in phone browsers.
6. No self-serve sign-up, free trial or payment gateway. Customers pay by invoice and bank transfer.
7. No client login, and no Google or Microsoft user sync.

## 6. Plans

| Plan | Charged per |
|---|---|
| Monitoring | monitored PC (same price for Background and Interactive mode) |
| Work | user with a Work login |
| Both | the two together |

1. List prices and per-customer custom prices are set in the Product Admin console, never in code. Amounts in the prototype and in Demo Exports are samples.
2. Monitoring-to-task matching needs both plans.

## 7. Testing

**Alpha testing:** bots act as the staff of a made-up company, "Demo Exports Private Limited".

## 8. Key decisions carried from the old project

1. **Monitoring modes:** Background and Interactive. In Interactive mode the employee also sees prompts and a limited summary of their own day. "Private time" exists only in Interactive mode, and pauses all capture while it is on. In both modes the program is listed and the person is told the PC is monitored (06-build-plan.md section 1).
2. **Lawful basis:** each customer confirms its lawful basis for monitoring in writing when it is set up.
3. **Task timer and Pause:** productivity is measured only from monitoring. Separately, employees start a timer on the task they are doing. Only one task can run at a time, a running-task bar shows it, and Pause stops that task's timer (for example, at lunch). Pause changes task time only. It does not change worked time or productivity, which keep following the monitoring rules.
