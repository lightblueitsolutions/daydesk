# docs/01-prd.md

Changelog: v5.1 (21 Dec 2026): owner's new requirements from the Feasibility thread added: live view one PC at a time with screenshot-based 4-tile view and per-monitor switch (D5); rules with full scope picker, validity and action list (E1). No other change.
Earlier: v5 (21 Dec 2026): final version; audit closed. Approved by the owner, 21 Dec 2026, 12:16 IST.
Earlier: v4.5 (21 Dec 2026): Employee-owned PCs get every feature inside the work account, where Stage 3 proves it can be limited to that account; Q-15 added.
Earlier: v4.4 (21 Dec 2026): PC set-up is now two settings (use + ownership); employee-owned captures screenshots and activity only; productivity lists per company or team; short off-task limit 2 minutes; teams kept for app lists, limits, blocking, shifts.
Earlier: v4.3 (21 Dec 2026): A4 (company-owned vs employee-owned Personal PCs), A6 (mode by role, override per person, never team), A9 (viewing scope with extra/excluded people), A10 (two-tier off-task), A11, A17 applied.
Earlier: v4.2 (21 Dec 2026): audit answers A1 to A3, A5, A7, A8, A12 to A16, A18 applied. Still open: A4, A6, A9, A10, A11, A17 and the Interactive-mode view check.
Earlier: v4.1 (21 Dec 2026): full audit: 8 approved features that were missing added (F097, F098, F106, F122 part, F142, F157, F175/F177, F176 part); employee no longer sees reconciliation results (F174); reconciliation results kept with Work data. Audit questions A1 to A18 pending.
Earlier: v4 (21 Dec 2026): all 18 remaining proposals confirmed by the owner; timer rule when the PC is off clarified (G1). Final draft for approval.
Earlier: v3.1 (21 Dec 2026): Q-10 closed: owner allows the owning company's legal name on the code-signing certificate only.
Earlier: v3 (21 Dec 2026): red-team batch 2 (R11 to R15) applied: timer safety stop, Private time daily limit, time zone per location, live-view hours in console; code-signing entity reopened (Q-10). Red-team round complete.
Earlier: v2 (21 Dec 2026): red-team batch 1 (R1 to R10) applied: idle-pause setting for task timers, screenshot settings by person/PC not team, blur one screenshot, live view pop-up at 4.5 minutes, export layout, seats, invisibility fallback, signing entity.
Earlier: v1 (21 Dec 2026): first full draft, built from the approved brief v4, the old project's feature register (F001 to F219) and the owner's answers to Rounds 1 to 8 (Q5 to Q41) in the "DayDesk · PRD" thread. Red-team round complete.

| | |
|---|---|
| Product | DayDesk (DD) |
| Document | Product Requirements Document (PRD) |
| Version | 5.1 |
| Date | 21 Dec 2026 |
| SaaS standard followed | v8.1 |
| Status | Approved by the owner, 21 Dec 2026 (v5); v5.1 adds only the owner's own 21 Dec requirements |
| Owner rule | Never mention the owning company |

Q-numbers (Q5 to Q41) point to the owner's answers in the PRD thread; F-numbers point to the old feature register.

## 1. What DayDesk is

DayDesk is a multi-tenant (many customers on one system, each kept apart) web product with a Windows program. It has two modules sold separately or together:

1. **Monitoring** — a program on each Windows PC records activity, screenshots and more; managers see it on monitor.daydesk.in. ₹750 per PC per month.
2. **Work** — tasks, task timers, timesheets and billing basics on work.daydesk.in. ₹150 per Work user per month.

With both, the product checks task timer time against the actual activity on the person's PC (the task-vs-activity check).

The three outcomes it must deliver (from the brief): every user's tasks tracked and reported; managers see screens, idle and productivity without being on site; task time checked against PC activity.

## 2. Users and roles

| Who | What they do | Where |
|---|---|---|
| **Product Admin** (DayDesk's own team) | Creates customers, sets plans, prices and seats, marks invoices paid, sees storage used, publishes banners, gives support | Product Admin Console, product.admin.console.daydesk.in (§24) |
| **Super Admin** (customer) | Owns the account: setup, roles, retention, seats, support access, handover | Both sites |
| **Admin** | Sets up locations, Areas, teams, users, PCs, rules, profiles | Both sites |
| **Manager** | Watches their teams and viewing scope, reviews alerts and the task-vs-activity check, assigns and approves tasks and timesheets | Both sites |
| **Employee** | Uses Work for tasks and the timer; in Interactive mode sees their own short daily summary | Work site; Monitoring summary only in Interactive mode |
| **View Only** | Sees reports for their teams and scope, changes nothing | Both sites |

All tenant roles are editable defaults on Role Master (§6.2). Every person has a product-wide 8-digit User ID that never changes (§7.3) and a product-wide username they can change (§5.1). People without a login (monitored only) need no email.

## 3. Who can do what
### 3.1 How access works

1. **Role decides WHAT a person can do** (view, create, edit, delete, export, approve). Roles are set on Role Master (§6, §8.2).
2. **Teams and viewing scope decide WHERE.** A person sees anyone in their teams (whole reporting chain by default, F177) **or** anything inside their own viewing scope: all locations, a whole location, chosen Areas, plus extra people from their branch or the whole company, minus excluded people in their branch. Either one is enough (Q14, A9).
3. **Employees** always see only their own things.
4. **Sensitive rights** start switched off for every role except Super Admin (Q8): live view, screenshots, recordings, screen text, printed-page images, approving uninstalls, retention.
5. Nobody changes their own monitoring settings (F178).
6. **No one deletes captured data by hand** (screenshots, recordings, alerts, activity), not even Super Admin. Only the retention period deletes it (Q24).
7. **Exporting media** (screenshots, recordings, screen text, printed-page images) is a sensitive right the customer grants per role; off by default except Super Admin; every export is logged (Q25).

### 3.2 Permissions table

Key: **V** view · **C** create · **E** edit · **D** delete · **X** export · **A** approve · **—** none · **★** sensitive, off by default, a Super Admin can switch it on per role.
Scope: Super Admin and Admin = whole company. Manager and View Only = their teams + viewing scope. Employee = own only.

| Area of the product | Super Admin | Admin | Manager | Employee | View Only |
|---|---|---|---|---|---|
| **Monitoring** | | | | | |
| Monitoring home, activity, apps, websites, typing and mouse speed | V X | V X | V X | Own summary in Interactive mode only (F166) | V X |
| Screenshots, day replay, screenshot timeline ★ | V X | V ★ | V ★ | — (never sees screenshots) | — |
| Live view, on-demand screenshot, record button ★ | V C | V C ★ | V C ★ | — | — |
| Remote lock / remote control ★ | C | C ★ | — | — | — |
| Recordings ★ | V X | V ★ | V ★ | — | — |
| Screen text (OCR), printed-page images, scan copies, clipboard log ★ | V X | V ★ | V ★ | — | — |
| Alerts | V A | V A | V A | Own alerts, Interactive mode only | V |
| Disputes on alerts (F066) | V A | V A | V A | C (own, Interactive only) | V |
| Task-vs-activity check (reconciliation): accept once, add to expected list | V E A X | V E A X | V E A X | — (never sees monitoring-based results, F174) | V X |
| Reconciliation on/off switch per person (logged) | E | E | — | — | — |
| **PCs and the program** | | | | | |
| PC list, health, inventory, network history | V E X | V E X | V | — | V |
| Assign PC type (Personal / Shared / Multi-user), Area, person, mode | C E | C E | — | — | — |
| Match Windows accounts to people on Multi-user PCs | E | E | — | — | — |
| Download installer / per-person install link | V | V | — | — | — |
| Approve an uninstall (email code) ★ | A | A ★ | — | — | — |
| **Rules and settings** | | | | | |
| Rules (warn, block, lock) and alert rules | V C E D | V C E D | V | — | V |
| Productivity profiles | V C E D | V C E D | V | — | V |
| Capture settings (screenshot frequency etc.: company, location, person/PC) | V E | V E | V | — | — |
| Retention per data type ★ | V E | V ★ | — | — | — |
| **Work** | | | | | |
| Projects, boards, tasks, comments | V C E D X | V C E D X | V C E D X (team) | V C E own and assigned | V X |
| Task timer (start, pause, stop) | own | own | own | own | — |
| Templates | V C E D | V C E D | V C E | V | V |
| Timesheets | V A X | V A X | V A X | V C E own | V X |
| Resource requests (version 2) | V C A | V C A | V C A | — | V |
| **Billing (inside Work)** | | | | | |
| Budgets, hours and ready-to-bill for team projects | V X | V X | V (team projects only) | — | V X |
| Clients and rates (quotes, invoices, expenses, collections in version 2) | V C E D X A | V C E D X A | — | — | V X |
| **Settings (Masters)** | | | | | |
| Location Master (with Areas), Teams | V C E D | V C E D | V | — | V |
| User Master (users, viewing scope, home location, Area) | V C E D X | V C E D X | V | Own profile | V |
| Role Master | V C E D | V C E D | — | — | — |
| Template Master, Terminology Master | V C E D | V C E D | — | — | — |
| Subscription, seat requests | V C | — | — | — | — |
| Hand over Super Admin | E | — | — | — | — |
| Audit trail | V X | V X | — | — | — |
| **Reports** | | | | | |
| Standard reports, scheduled email reports | V X C | V X C | V X C (scope) | — | V X |
| Export screenshots, recordings and other media ★ (every export logged) | X | X ★ | X ★ | — | — |
| Export all company data at once (F200) | X | — | — | — | — |
| AI connector (MCP) | per role (§22) | per role | per role | per role | per role |

**Product Admin** (the product's own team, separate console, F197): creates customers, sets plans, prices and seats, marks invoices paid, sees storage used. Support access to a customer's data is allowed and every access shows in that customer's audit trail (F192).

## 4. The data DayDesk keeps, in plain words

**Company structure**
1. **Organisation (customer):** one per customer; 10-digit Organisation ID.
2. **Location:** a branch; belongs to the organisation.
3. **Area:** a department or counter inside a location (the customer can rename the word).
4. **Team:** a group of people with a manager; can span locations.
5. **Person (user):** belongs to one home location and one Area, any number of teams. Has an 8-digit User ID (product-wide, never changes), a username (product-wide, editable), an optional free-text Employee ID (F157), a role, a viewing scope, a monitoring mode, and flags: has Work login, is monitored, reconciliation on/off.
6. **Role** and **viewing scope:** what a person can do, and where.

**PCs**
7. **PC:** has a PC use (Personal, Multi-user or Shared) and an ownership (Company-owned or Employee-owned). A Personal PC takes its person's location and Area; Shared and Multi-user PCs have their own.
8. **Windows account link:** on a Multi-user PC, each Windows account is tied to one person, with that person's mode.
9. **PC details:** hardware inventory, program version, last seen, network connection history, location snapshot every X hours.

**What is captured** (each kept for the retention period the customer picks for that type)
10. **Activity:** worked time, idle time, apps and websites with time spent, all credited to a person (Personal, Multi-user) or to the PC (Shared).
11. **Input counts:** key presses, clicks and mouse-active minutes per minute (never the keys themselves), giving typing speed, click rate and mouse activity.
12. **Screenshots**, **recordings**, **screen text (OCR)**, **print jobs with page images**, **scans**, **clipboard events**, **USB events**, **failed PC sign-ins**.
13. **Live view sessions:** who watched which PC, when and for how long.

**Rules and alerts**
14. **Rules** and **alert rules**, **alerts**, **disputes**, **productivity profiles** (app and website groups), **capture settings** at three levels.
15. **Uninstall requests** and their approvals.

**Work**
16. **Project → board → task → subtask**, with comments, watchers, attachments, custom fields, expected apps and websites, templates.
17. **Task timer entries:** start, pause, stop; one running task per person.
18. **Reconciliation results:** task time compared with activity; flags, accept-once decisions. Kept with Work data, so they stay after the activity behind them reaches its retention limit.
19. **Timesheets** (resource requests in version 2).
20. **Billing (version 1):** clients, currencies, rates, budgets. Quotes, invoices, expenses and payments come in version 2.

**Product-wide (console)**
21. **Subscription**, **seat requests**, **invoices to customers**, **payments**, **usage events**, **announcements**, **audit trail**.

**How it connects, in one line:** Organisation → Locations → Areas → PCs; Organisation → People → Teams; each capture record points to one PC and, except on Shared PCs, to one person; each task timer entry points to one person and one task; reconciliation compares the two for the same person and time.
## 5. How each PC is set up and how activity is credited

Every PC has **two settings** (A4, owner 21 Dec 2026):

**Setting 1 — PC use (who uses it)**

| PC use | What it is | Whose activity | Place shown |
|---|---|---|---|
| **Personal PC** | Used by one person. A person can have several | Counts for the assigned person | The person's home location and Area (Q16) |
| **Multi-user PC** | Several people, each with their own Windows account, one at a time | Each Windows account is tied to one person and counts for them; only the account in use counts (A17); each person has their own mode | Its own location and Area |
| **Shared PC** | Used by anyone; not tied to a person | Counts for the PC only (F089) | Its own location and Area |

**Setting 2 — Ownership (which Windows accounts are watched)**

| Ownership | What is captured |
|---|---|
| **Company-owned** | Every Windows account on the PC. The PC page shows which Windows user is signed in, as information only. On a Multi-user PC an unknown account shows as "Unmatched" and can raise an alert |
| **Employee-owned (BYOD: bring your own device; same in India)** | Only the Windows account(s) chosen as work accounts, and only while a work account is in use. Every DayDesk feature applies inside the work account (activity, screenshots, live view, recordings, rules, print, clipboard, USB, network, location, failed sign-ins), as far as Stage 3 proves each can be limited to that account alone; any feature that can't be limited is switched off on these PCs. Other accounts are never captured, listed or named; the PC shows "Not in work account" like offline. Machine-wide data (hardware inventory beyond PC name and Windows version, installed-apps list) is never collected (A4, owner 21 Dec 2026) |

Examples of the combinations:
1. Personal + Company-owned: a laptop the company gives one employee.
2. Personal + Employee-owned: an employee's own PC with a separate work account.
3. Shared + Company-owned: a reception PC; everything on it is tracked for the PC.
4. Shared + Employee-owned: an employee's own PC with one work account that five colleagues share for small tasks; only that account is tracked, for the PC, not for any person.
5. Multi-user + Company-owned: one company PC where several people each have their own account.
6. Multi-user + Employee-owned: allowed; only the matched work accounts are captured, other accounts are ignored silently.

Rules that apply to all types:

1. **Modes:** Background (nothing visible to the employee) or Interactive (employee sees prompts and a short summary of their own day). Each role carries a default mode; a person gets their role's mode unless it is changed for them when they are created or later. Never set per team, because people move between teams (A6). Shared PCs behave like Background.
2. **Settings order** (screenshot frequency and every capture setting): person or PC → role → location → company default for that PC type. Never team (Q11, R7, A6).
3. **Places:** Organisation → Locations → Areas (renamable: Counter, Department) → PCs (Q9). People also belong to Teams (who they report to), which can span locations (Q21).
4. **Seeing data:** a person sees anyone in their teams **or** anything in their own viewing scope (Q14). The viewing scope is set per person: chosen locations or Areas, plus extra people picked from their own branch or the whole company, minus people excluded inside their own branch (A9). The role decides what they can do there (Q15). There are no per-person permission exceptions: a different set of rights means a new role (A9).
5. **Billing:** ₹750 per PC whatever its type, including a Multi-user PC used by several people (Q39). PCs beyond paid seats wait and capture nothing (Q38).
6. **Never visible:** no employee is ever shown that they are being watched live, in any mode (Q37).

## 6. User stories

A user story is one feature from the user's side. **Must** = version 1, built now before the pilot. **Later** = version 2, months later.

### 6.A. Getting a customer set up

| # | Story | Tag | From |
|---|---|---|---|
| A1 | As a Product Admin, I create a customer with plan, seats, prices and its Super Admin's email, so the customer can start | Must | F179, F203, F207 |
| A2 | As a Super Admin, I follow a first-login checklist (locations, Areas, teams, users, productivity profile, download program) | Must | F180 |
| A3 | As a Super Admin, I set up Location Master with Areas, Teams, User Master and Role Master; on each person I set the viewing scope with an advanced picker (locations, Areas, extra people from the branch or whole company, excluded people) | Must | F093, §8.2, Q9, A9 |
| A4 | As a Super Admin, I import users, PCs, tasks and app lists from a spreadsheet | Must | F133 |
| A5 | As a Super Admin, I rename product words (Location → Branch, Area → Counter) on Terminology Master | Must | F129 |
| A6 | As a Super Admin, I request more seats; the Product Admin approves and invoices. A PC installed beyond paid seats shows "Waiting for seat" and captures nothing until a seat is free | Must | F181, Q38 |
| A7 | As a Product Admin, I see each customer's plan, seats, paid status, PCs reporting, storage used and program versions; I lock or unlock and mark invoices paid | Must | F197 |
| A8 | As a Product Admin, I show announcement banners to all or chosen customers | Must | F199 |
| A9 | As a Super Admin, when a person leaves I deactivate them: the seat frees at once, their data stays for the retention period, their PC goes to Unassigned | Must | F204 |
| A10 | As a Super Admin, I export all company data at any time | Must | F200 |
| A11 | As a Super Admin, I switch on 24-hour support access so the Product Admin can open screenshots and recordings; without it, Product Admin sees activity, settings and reports only, never live view; every access is in my audit trail | Must | F192, Q41, §10.3 |

### 6.B. PCs and the program

| # | Story | Tag | From |
|---|---|---|---|
| B1 | As an Admin, I download one installer with my company built in; new PCs appear as Unassigned | Must | F182 |
| B2 | As an Admin, I set each PC's use (Personal, Multi-user, Shared) and ownership (Company-owned, Employee-owned with chosen work accounts), Area and person, and change them later without reinstalling | Must | F094, Q17, A4 |
| B3 | As an Admin, on a Multi-user PC each Windows account is tied to one person with its own mode (method decided in Feasibility: per-person install link or matching) | Must | Q18, Q19 |
| B4 | As an Admin, I set a default mode on each role; when creating or editing a person I keep the role's mode or change it for that person only; it can be switched both ways remotely; never per team | Must | F090, A6 |
| B5 | As an Admin, Background mode is fully invisible on the PC: no icon, no pop-up, nothing in the taskbar | Must | F219, F047 |
| B6 | As an Admin, the program runs as a protected service that restarts if stopped; every stop is logged as tampering | Must | F186 |
| B7 | As an Admin, uninstalling needs an approver's User ID plus an email code to that approver (same customer only, limited tries); every attempt alerts | Must | F183, Q5 |
| B8 | As an Admin, the program updates itself, first on a small share of PCs, then everyone | Must | F059, F184 |
| B9 | As an Admin, the program keeps 7 days of data offline, encrypted, and sends it when back online | Must | F189 |
| B10 | As an Admin, I see each PC's health: last seen, program version, online or offline, clock wrong by more than 5 minutes | Must | F058, F188 |
| B11 | As an Admin, I see each PC's hardware inventory | Must | F087, F208 |

### 6.C. What is captured

| # | Story | Tag | From |
|---|---|---|---|
| C1 | Worked time, idle time, first and last activity (attendance) per person, or per PC for Shared PCs | Must | F002, F051, F216 |
| C2 | Apps and websites with full address and time spent | Must | F096 |
| C3 | Key-press counts, clicks and mouse-active minutes, giving typing speed (WPM), click rate and mouse activity over chosen periods | Must | F095, Q20 |
| C4 | Screenshots at the set frequency, separate per screen, with settings at four levels (person or PC, role, location, company default per PC type); steps from 1 minute to 4 hours, including 2.5, 3, 3.5 and 4 hours | Must | F048, Q11, R7, A6, A11 |
| C5 | Screenshot blur, and screenshots off, per person or PC (or per location) | Must | F038, R7 |
| C6 | Recordings triggered by a rule, or by the record button in live view | Must | F039, F092, F073 |
| C7 | Screen text read (OCR) so screenshots and recordings can be searched and rules can fire on words | Must (cost check in Feasibility) | F003, F006 |
| C8 | Print jobs with details and an image of every printed page | Must | F007, F209, F210 |
| C9 | Scans and USB plugged in or removed; clipboard logging (time, person, PC and the copied content) is a company switch, off by default, with its own retention period | Must | F008, F056, F211, A2 |
| C10 | Network connections and internet drops per PC | Must | F010, F212 |
| C11 | PC location snapshot every 4 hours, only from the person's first activity of the day until midnight; a company switch, off by default | Must | F012, A12 |
| C12 | Failed Windows sign-ins on Personal and Multi-user PCs | Must | Q22 |
| C13 | Private time (Interactive only) pauses all capture; can be switched off for a person; customer sets a daily limit (default 60 minutes) and going over raises an alert | Must | F011, R13 |
| C14 | PC speaker sound in live view only (never in recordings, never the microphone); a company switch; live view starts muted with an Unmute button | Must (only if feasible and low cost; otherwise not built) | F067, A8 |

### 6.D. Seeing what happened (Monitoring)

| # | Story | Tag | From |
|---|---|---|---|
| D1 | As a Manager, Monitoring opens on yesterday's team summary: hours, productive %, off-task flags, late or missing | Must | F169, F217 |
| D2 | As a Manager, I see a person's activity timeline (screen, keyboard, mouse tabs) | Must | F215 |
| D3 | As a Manager, I scroll a day's screenshots on a timeline and replay the day hour by hour | Must | F050, F080 |
| D4 | As a Manager, I open a location, see its Areas and every PC in each, and click through | Must | Q9, Q10 |
| D5 | As a Manager with the right, I open one PC as real live video (one PC at a time per viewer); a 4-tile view shows a fresh screenshot of each PC every 2 to 3 seconds and any tile opens as live video; a PC with two or more monitors streams one monitor at a time with a Screen 1 / Screen 2 switch, and "All screens" shows the latest screenshot of each; asks "Are you still watching?" at 4.5 minutes and ends at 5 minutes if not clicked; sound muted by default | Must | F001, F024, F195, F193, A18, owner 21 Dec 2026 |
| D6 | As a Manager with the right, I take a screenshot or a recording from live view; every use is logged | Must | F057, F092 |
| D7 | As a Super Admin, I lock or remote-control a PC from live view | Later | F026 |
| D8 | As an Employee in Interactive mode, I see a short summary of today and the last 7 days (no screenshots, no app list) | Must | F023, F166, F174, A5 |
| D9 | As a Manager, I compare office vs remote and across branches and teams | Later | F013, F070 |
| D10 | As a Manager, I see a live "working now" board per branch | Must | F069 |
| D11 | Productivity profiles: app and website groups marked productive, unproductive or neutral, set for the whole company or for a team (for example YouTube allowed for a creative team, flagged for accounts); imports recalculate at once | Must | F037, F218, owner 21 Dec 2026 |
| D12 | Targets: expected worked and productive hours per person or team, actual vs expected; plus monthly or recurring task-completion targets with an end-of-month on-time / late / missed report per person, team or role | Must | F122 |
| D21 | Managers are monitored too; a manager sees their own full monitoring data plus their reportees' (whole reporting chain by default, or direct reportees only: a company setting) | Must | F175, F177 |
| D22 | People marked "not monitored" (for example office admins with no PC) are hidden from monitoring lists and filters | Must | F097 |
| D13 | Shifts per team, with the shift picked by nearest start time; overnight work counts on the start date | Must | F052, F205 |
| D14 | Break policy, break detection and over-break alerts | Must | F079, F121 |
| D15 | Idle time can be discarded; time-clock rounding | Must | F019, F020 |
| D16 | Focus time, meetings, AI-tool usage reports | Later | F009, F014, F015 |
| D17 | Fake activity detection (jigglers, too-regular input), flagged for review, never auto-deducted | Must | F187 |
| D18 | "Someone else is using this PC": alert when typing, clicking or hours jump far from the person's last 30 days (Personal and Multi-user only) | Must | Q23 |
| D19 | Anomaly flags and a risk score per person | Must | F071, F072 |
| D20 | Leaderboard and badges | Later | F083 |

### 6.E. Rules and alerts

| # | Story | Tag | From |
|---|---|---|---|
| E1 | As an Admin, I build rules: pick a rule type; set who it applies to with the shared scope picker (whole company / one or more locations / chosen Areas or counters in one location / the same Area across several chosen locations / chosen teams, which can span locations / chosen people / any mix, plus people excluded); set validity (until a date, indefinitely, or only while chosen conditions are true) and time window; pick any actions when it fires (capture location now, take one screenshot, take screenshots every minute for X minutes, start a screen recording, warn or block, lock the PC, notify chosen people or the manager, notify the employee in Interactive mode only); enforced on the PC. The rules page is a Stage 4 design priority | Must | F004, F213, owner 21 Dec 2026 |
| E9 | As a location's manager, I press "Silence alerts for today" on a public holiday so late and missing alerts don't fire (no holiday calendar; F053/F123 stay rejected) | Must | A3 |
| E2 | As an Admin, I build alert rules: late login, long idle, unproductive apps, failed PC sign-ins, tampering, PC silent 15 minutes | Must | F035, F214, F027, F185, Q22 |
| E3 | Website and app blocking; where full blocking isn't possible, alert at once | Must | F055 |
| E4 | Focus mode blocks distracting sites for a set time | Later | F088 |
| E8 | Approvals (timesheets, disputes, seat-free requests) go to the approver set per role: anyone in a role, a chosen person in that role, or the employee's reporting manager | Must | F098 |
| E5 | Alerts arrive in the app and by email; each type has its own on/off and recipients; urgent ones instant, the rest in a daily digest | Must | F172, F173, F102 |
| E6 | As an Employee in Interactive mode, I see pop-up warnings and can dispute an alert; idle prompt on return | Must | F005, F032, F066, F074 |
| E7 | As a Manager, I nudge an employee with a message | Later | F081 |

### 6.F. Work (tasks)

| # | Story | Tag | From |
|---|---|---|---|
| F1 | As a Manager, I create projects (with sub-projects), boards, tasks and subtasks; a task can also stand alone | Must | F105, F159, F162 |
| F2 | Tasks have labels, dates, priority, attachments, comments with @mentions, watchers, full history | Must | F018, F016, F029, F064, F104, F114 |
| F3 | As an Employee, My Work shows my tasks and projects; tasks are visible to every person with a Work login, whatever their mode | Must | F103, F174 |
| F4 | Task IDs carry the project code (P004-TSK-019) | Must | F141 |
| F14 | Work dashboard: total, active, completed, upcoming and overdue projects, due this week, completion rate, team members | Must | F106 |
| F15 | Task page header has Start and Complete buttons and a breadcrumb Project / Board / Task ID; task alerts also arrive as browser notifications | Must | F142, F176 |
| F5 | Views: list, board, table, Gantt, saved filters | Must | F120 |
| F6 | Templates with boards, day offsets and default assignee roles; save a project as a template; starter library | Must | F107, F134 to F138, F144 to F146 |
| F7 | Recurring tasks and checklists | Must | F030, F139 |
| F8 | Custom fields, task types (neutral defaults: Task, Subtask, Milestone; customers add their own; industry types only inside optional starter templates, §16), skills, dependencies, set parent | Must | F110 to F112, F127, F128, F140, A13 |
| F9 | Workflow rules, auto-assign on stage change, SLA targets | Later | F033, F108, F109 |
| F10 | Planning, capacity and workload views; resource requests | Later | F063, F116, F118, F125 |
| F11 | Timesheets filled from tracked activity, approved by the set approver | Must | F076, F117 |
| F12 | Employee daily self-report; end-of-day report | Must | F034, F165 |
| F13 | Archive; feedback on done tasks; org chart | Must | F113, F115, F126 |

### 6.G. Task timer and the task-vs-activity check

| # | Story | Tag | From |
|---|---|---|---|
| G1 | As an Employee, I start a task timer; a running-task bar shows it; only one task runs at a time; Pause stops only the task timer | Must | F176, brief 8.4 |
| G2 | As a Manager, each task or project has a list of expected apps and websites | Must | F160 |
| G3 | The product compares task time with the activity on the person's PCs in two tiers: an app that is allowed for the person's team or company but not on the task's expected list is flagged after a longer limit (default 10 minutes); an app on no allowed list (for example YouTube for an accounts team) is flagged after a short limit (default 2 minutes). Both limits are set by the company and can be changed per team, person or task | Must | F099, F163, A10 |
| G4 | As a Manager, from the report I accept a flagged app once, or add it to the task's expected list | Must | F161, F164 |
| G5 | Estimated vs actual hours; alert when tracked time passes the estimate by a set % | Must | F017, F132 |
| G6 | The product suggests which task untagged time belongs to; the employee confirms in one click | Must | F131 |
| G8 | As an Admin, I choose whether task timers pause when the PC goes idle: a company default, changed per project or per task (for example "Don't pause when idle" for phone calls). Paused-by-idle time is task time only; worked time and productivity still follow monitoring | Must | R3 |
| G9 | Any task timer running longer than a customer-set limit (default 10 hours) stops and is flagged "Stopped automatically" | Must | R11 |
| G7 | As an Admin, I switch the check off for a person (logged); it is off automatically for Work-only people and people with no Personal or Multi-user PC | Must | Q12, Q26 |

### 6.H. Billing (inside Work)

| # | Story | Tag | From |
|---|---|---|---|
| H1 | Clients with full profiles, billable switch per project and task | Must | F101, F119, F148 |
| H2 | Rates by client, project, role or person with effective dates; currencies with manual rates | Must | F147, F149 |
| H3 | Budgets with burn-down and over-budget alerts | Must | F150 |
| H4 | Ready-to-bill, invoices with India GST preset, quotes, expenses, collections | Later | F151 to F155, F167 |

### 6.I. Reports

| # | Story | Tag | From |
|---|---|---|---|
| I1 | Standard reports filterable by person, team, location, Area, project, task, date; download as Excel or PDF | Must | F171, F061, F170 |
| I2 | Scheduled report emails daily, weekly, monthly | Must | F170, F036 |
| I3 | Weekly scorecard per person | Must | F062 |
| I4 | Weekly AI-written manager digest | Later | F084 |

### 6.J. Security, sign-in and settings

| # | Story | Tag | From |
|---|---|---|---|
| J1 | One sign-in for Monitoring and Work (two addresses) | Must | F168, F206 |
| J2 | Two-factor per role; on by default for Super Admin and any role with sensitive rights | Must | F190, §5.7 |
| J3 | Wrong passwords on the DayDesk site email the account owner after 3 tries | Must | Q22 |
| J4 | Manager and admin sign-in limited to office internet addresses (optional per customer) | Later | F191 |
| J5 | Retention per data type, rolling, chosen by the customer within set ranges (section 9); nobody deletes captured data by hand | Must | F060, Q24, Q32 to Q36 |
| J6 | Every live view, media export, setting change, reconciliation switch and Product Admin access goes to the audit trail. The employee is never shown that they are being watched, in any mode | Must | F025 (audit part only), F192, Q25, Q37 |
| J7 | Non-payment: 7 days' grace with reminders, then the dashboard locks; capture stops 15 days later | Must | brief, Q12 A |
| J8 | AI connector (MCP) per role | Must | F068, §22 |
| J9 | Phone browsers: tasks, reports, alerts; no live view or screenshots | Must | F202 |
| J10 | As a Super Admin, I blur one screenshot that captured something that must not be kept, with a reason saved to the audit trail; nothing is deleted | Must | R8 |

## 7. Normal path, edge cases and failure screen for every version 1 story

How to read this: **Normal** = the steps when all goes well. **Edge** = unusual but real situations and what the product does. **Failure screen** = what the user sees when it goes wrong. Every failure screen also has a "Try again" or "Back" button and is logged for support, unless stated. 

### 7.A Getting a customer set up

| # | Normal | Edge | Failure screen |
|---|---|---|---|
| A1 | Product Admin fills company name, plan(s), seats (PCs and Work users), price (list or custom), Super Admin email → saves → Super Admin gets an invitation email | Same email already used in DayDesk → blocked, because usernames and emails are product-wide; custom price lower than cost → warning only | "Couldn't create the customer: this email is already used. Use another email." |
| A2 | Super Admin opens the invitation, sets a password and two-factor, sees a checklist: locations, Areas, teams, users, productivity profile, download program; each item ticks when done | Super Admin skips the checklist → it stays on the home page until finished; invitation link older than 7 days | "This invitation has expired. Ask DayDesk support to send a new one." |
| A3 | Super Admin adds locations, then Areas inside each, then teams, then users with home location, Area, teams, role, viewing scope and mode | Deleting a location that still has PCs or people → blocked until they are moved; renaming is always allowed | "This location still has 4 PCs and 12 people. Move them first." |
| A4 | Download the spreadsheet template → fill → upload → preview with row-by-row errors → confirm | Duplicate usernames, unknown locations, bad emails → those rows rejected, good rows still import | "12 rows have problems. Fix them and upload again, or import only the 88 good rows." |
| A5 | Terminology Master shows each product word with a box for the customer's word; saved words show on every screen | Empty box → product word is used | "Couldn't save. The word can be 1 to 30 letters." |
| A6 | Super Admin clicks "Request seats", enters number → Product Admin sees the request → approves → seats rise; invoice is handled outside DayDesk (no payment gateway) | PC installed beyond paid seats (a Shared PC uses one PC seat) → "Waiting for seat", captures nothing, Super Admin alerted; a Work login beyond paid Work seats can't be created until seats are added (R6) | On the PC list: "3 PCs are waiting for a seat. Request more seats." |
| A7 | Product Admin console lists customers with plan, seats used/paid, paid status, PCs reporting, storage used, live-view hours, program versions; actions: mark paid, lock, unlock | Customer locked → their users see the lock screen; capture continues for 15 days then stops (J7) | Console: "Couldn't load customers. Retry." |
| A8 | Product Admin writes a banner, picks all or chosen customers and dates → users see it at the top of every page until it ends or they close it | Two banners at once → newest on top | Console: "Couldn't publish the banner." |
| A9 | Admin deactivates a person → seat frees at once, sign-in stops, their Personal PC moves to Unassigned, data kept for retention | Person is the only Super Admin → blocked until another Super Admin exists; person has a running task timer → timer stops at deactivation | "You can't deactivate the only Super Admin. Hand over first." |
| A10 | Super Admin clicks "Export all data" → job runs in the background → email with a download link valid 24 hours. One zip with reports as Excel and a separate Screenshots folder (and Recordings folder) inside (R5) | Very large export → same folder layout split into numbered parts (part 1, part 2…) | "The export failed. We've been told and will retry within an hour." |
| A11 | Super Admin switches on "Support access" → chooses 24 hours → Product Admin can open screenshots and recordings until it ends | Super Admin switches it off early → access ends at once | Product Admin, without access: "Media is locked. Ask the customer's Super Admin to switch on support access." |

### 7.B PCs and the program

| # | Normal | Edge | Failure screen |
|---|---|---|---|
| B1 | Admin downloads the company installer → installs on a PC → PC shows on the PC list as Unassigned within 2 minutes | No internet during install → install completes, PC appears when online; Unassigned PC captures only health and tamper events (R9) | PC list: "No PCs yet. Download the program and install it on a PC." |
| B2 | Admin opens a PC → picks PC use and ownership → for Employee-owned, the work Windows account(s) are chosen (method from Stage 3, same as Multi-user) → Area and person → saved; change any time with no reinstall | Switching Company-owned → Employee-owned stops capture on other accounts at once; company-owned Personal PC reassigned → past data stays with the old person | "Couldn't save. A Personal PC needs a person." |
| B3 | Multi-user PC: each Windows account is tied to one person (method from Feasibility); each gets their own mode; one person can be tied on many PCs | Two accounts signed in with Switch user → only the account in use counts (A17); new Windows account appears → "Unmatched", captures as unmatched, alert fires; same person tied twice on one PC → blocked | "This Windows account is not matched to anyone yet." |
| B4 | Admin sets the mode on a role, or on one person → reaches the PC within 1 minute when online | Person moved to a new role → takes the new role's mode unless their own mode was changed; PC offline → applies when it reconnects | "Mode change waiting: PC offline since 10:42." |
| B5 | Background mode: no icon, window, pop-up, tray or taskbar item; not in the normal Programs list if Stage 3 proves it safe; otherwise listed only as "DayDesk Agent" (R1) | Antivirus flags it → code signing and allow-list steps (Feasibility) | No employee-facing screen exists |
| B6 | Program runs as a protected service; if stopped it restarts and logs a tamper event | Stopped repeatedly → one alert per 10 minutes, not per stop | Manager alert: "Program on PC-014 was stopped 3 times today." |
| B7 | Person at the PC starts uninstall → enters an approver's User ID → if that approver is in the same customer and has the right, they get an email code → they approve → uninstall runs; every attempt alerts | Wrong or other-customer User ID → same generic message (no hint); 5 tries per hour per PC; PC offline → attempt is reported when back online | On the PC: "Uninstall not approved." |
| B8 | New program version goes to 5% of PCs, then all after a clean day | Problem found → rollout stops automatically, Product Admin alerted | Console: "Rollout paused: crash rate above limit." |
| B9 | No internet → program stores up to 7 days, encrypted; sends everything when back | Space runs out → oldest screenshots dropped first, activity always kept | PC page: "Offline 3 days. Data will upload when it reconnects." |
| B10 | PC page shows last seen, version, online/offline, clock difference | Clock wrong by over 5 minutes → flagged; all times use server time | PC page: "Clock is 12 minutes off. Times shown use server time." |
| B11 | PC page shows CPU, RAM, disks, GPU, displays, make and model, Windows version | Hardware changes → new values and the date of change | "Hardware details not received yet." |

### 7.C What is captured

| # | Normal | Edge | Failure screen |
|---|---|---|---|
| C1 | Worked time = PC on and the person signed in to Windows (or Shared PC on); idle after X minutes without input; first and last activity = attendance | Overnight work counts on the shift start date; Private time is neither worked nor idle | Report cell: "No data: PC offline" instead of zero |
| C2 | Each app and website with full address, start and end time, credited to the person (Personal, Multi-user) or the PC (Shared) | Private/incognito windows still tracked by app name; site address whenever Windows allows it (checked in Stage 3) | Timeline gap labelled "Not captured" |
| C3 | Counts per minute: key presses, clicks, mouse-active; shown as typing speed (WPM, 5 key presses = 1 word, over typing minutes only), click rate, mouse-active minutes; periods: today, 1, 7, 10, 30 days, custom, all time within retention | No typing in the period → "—", not 0 | "Not enough typing in this period to show a speed." |
| C4 | Screenshots at the set frequency, one per screen; setting chosen in this order: person or PC → role → location → company default for that PC type | Screen locked or PC asleep → no screenshot; Private time → none; 1-minute option allowed | Screenshot tile: "No screenshot: screen locked" |
| C5 | Admin turns on blur, or turns screenshots off, for a person, PC or location | Person-level setting always beats the location's | — |
| C6 | Rule breaks or "Record" pressed in live view → clip saved under recordings, length as set | Two triggers at once → one clip covering both | "Recording failed: PC went offline." |
| C7 | Text on screenshots and recordings is read and stored; search box finds keywords; rules can fire on words | Built only if Feasibility cost check passes | "Screen text not available for this screenshot." |
| C8 | Every print job: document name, time, printer, pages, copies, colour, app, person; plus an image of each printed page | Printer driver doesn't allow page capture → log kept, image marked "Not available" | "Page image not available for this printer." |
| C9 | Scans (time, scanner, app, saved file); USB plugged in or removed; if clipboard logging is on: time, person, PC and copied text up to 1,000 characters | Copied image → logged as "image copied", image not stored; clipboard switched off → nothing logged | — |
| C10 | Each network connection (Wi-Fi or cable, name, start, end) and each internet drop | Mobile hotspot → logged as Wi-Fi with its name | — |
| C11 | If switched on: a location snapshot from the network (not GPS) at the person's first activity and every 4 hours after, until midnight | Location not available → "Unknown"; Shared PC → from the PC's first activity | — |
| C12 | Failed Windows sign-ins on Personal and Multi-user PCs are recorded; alert rule (default 3 in 10 minutes) | Shared PC → not tracked | Alert: "3 failed sign-ins on PC-022 at 09:14." |
| C13 | Interactive mode: employee clicks Private time → all capture pauses → clicks again to resume | Admin has switched Private time off for this person → button hidden; Private time passes the daily limit → alert to the manager; capture never restarts on its own; shown in reports as Private time, not idle | Employee: "Private time is not available for your account." |
| C14 | If the company switch is on: live view starts muted; the viewer presses Unmute to hear the PC's speakers | Built only if feasible and low cost; never stored | "Sound not available on this PC." |

### 7.D Seeing what happened

| # | Normal | Edge | Failure screen |
|---|---|---|---|
| D1 | Manager opens Monitoring → yesterday's team summary: worked hours, productive %, off-task flags, late or missing people | Manager with no team → shows the viewing scope's PCs instead; nobody worked yesterday (holiday) → "No activity yesterday" | "Couldn't load the summary. Retry." |
| D2 | Open a person → timeline with screen, keyboard and mouse tabs; green active, grey idle | Person on several PCs → one timeline, colour per PC | "No activity for this day." |
| D3 | Open screenshots → thumbnail timeline with a scrubber; day replay hour by hour; filter by screen and PC | Screenshots past retention → gone, with a note | "Screenshots older than 3 years are deleted under your retention setting." |
| D4 | Open a location → Areas listed → each shows its PCs (Personal, Shared, Multi-user) with status; click a PC to open it | Location in scope but Area not → only the chosen Areas show | "You don't have access to this location." |
| D5 | Wall shows each PC's last screenshot → click a PC → real live video of one monitor, with Screen 1 / Screen 2 switch and "All screens" (latest screenshot of each) → or press "View 4" → 4 tiles refreshing a screenshot every 2 to 3 seconds, click any tile for live video → "Are you still watching?" at 4.5 minutes, ends at 5 → at most 25 live streams per customer at once | Video can't connect → fresh screenshot every 2 to 3 seconds, labelled "Screenshot only — live video unavailable"; 26th stream → blocked; never any sign on the employee's PC | "25 live views are already open in your company. Close one and try again." |
| D6 | In live view press "Screenshot" or "Record" → saved; every use logged | Clip still recording when live view closes → clip ends and saves | "Couldn't save the recording." |
| D8 | Interactive employee opens My Day: first start, end, worked, idle, break, productive hours for today and the last 7 days; never screenshots, app list, websites or anything about live view | Switched off for this person → menu hidden | — |
| D10 | "Working now" board: per branch, people working, idle, offline | Over 5,000 people → paged by location | "Live board paused: reconnecting." |
| D11 | Productivity profiles: groups of apps and sites marked productive, unproductive or neutral, set for the whole company or per team; import recalculates shown data at once | App in no group → neutral; a team's list beats the company list for that team's people | "Import failed on row 14: unknown group." |
| D12 | Targets per person or team: expected worked and productive hours; actual vs expected on reports; monthly task-completion targets with an end-of-month on-time / late / missed report | No target set → column hidden | — |
| D21 | Manager opens Monitoring → sees own data and reportees' data; company setting decides whole chain or direct reportees | Manager with no reportees → sees own data and viewing scope only | — |
| D22 | Admin marks a person "not monitored" → hidden from monitoring lists, filters and seat count | A not-monitored person is assigned a Personal PC → warning, and the PC captures for nobody until changed | "This person is not monitored. Change it before assigning a PC." |
| D13 | Team has permitted shifts; the shift picked is the one whose start is nearest the actual start; extra time shown separately | No shift set → day runs 00:00 to 24:00 | — |
| D14 | Break policy with limits; product learns usual lunch window from past away time; over-break alert | Fewer than 10 days of history → no learned window yet | — |
| D15 | Admin chooses to discard idle time or round clock times | Turning on discard changes reports from that day forward only | — |
| D17 | Too-regular input or jiggler apps flagged as suspicious for review; never deducted automatically | Accessibility tools that click automatically → admin can mark an app as allowed | — |
| D18 | Person's typing speed, click rate and hours compared with their last 30 days; big jump → "Possible other user" alert | Fewer than 30 days → no alert; Shared PC → never | — |
| D19 | Flags for sudden productivity drops, off-hours work, unusual apps; risk score per person | Score shown only to roles with the right | — |

### 7.E Rules and alerts

| # | Normal | Edge | Failure screen |
|---|---|---|---|
| E1 | Admin opens Rules → New rule → picks the type → fills criteria → scope picker (the same component as the viewing-scope picker in User Master) → validity → actions → saves → active on PCs within 1 minute | Background mode → "notify the employee" and "warn" are skipped silently; Employee-owned PC → actions run only inside the work account; "capture location" when location is switched off for the company → greyed out with the reason; rule past its end date → shown as Expired, kept for audit; block not possible on a site → falls back to instant alert | "Rule saved, but 6 PCs are offline and will get it when they reconnect." |
| E9 | Manager presses "Silence alerts for today" for a location → late, missing and long-idle alerts for that location stop until midnight; logged | Pressed by mistake → "Undo" for the rest of the day | — |
| E2 | Alert rules: late login, long idle, unproductive apps, failed PC sign-ins, tampering, PC silent 15 minutes, unmatched Windows account, possible other user | Same alert repeating → grouped, one per 10 minutes | — |
| E3 | Block a site or app per team; if blocking isn't possible, alert at once when opened | VPN or other browser used → alert on app name | — |
| E8 | Item needs approval → goes to the approver set on the role → approver acts in the app | Approver on leave or deactivated → anyone else in that approver role can act | "No approver is set for this role. Ask your admin." |
| E5 | Alerts show in the app and by email; each type has its own on/off and recipients by role; urgent ones instant, the rest in one daily email | Recipient has no email → in-app only; Background-mode people never receive any monitoring email | — |
| E6 | Interactive mode: pop-up warning when a rule fires; idle prompt on return asks what they were doing; employee can dispute an alert with a comment; manager accepts or rejects | Background mode → none of this appears | Employee: "Couldn't send your dispute. Try again." |

### 7.F Work

| # | Normal | Edge | Failure screen |
|---|---|---|---|
| F1 | Create project (optionally under a parent) → boards → tasks → subtasks; or a standalone task | Deleting a project with logged time → archive instead | "This project has logged time. Archive it instead." |
| F2 | Task has labels, dates, priority, attachments, comments with @mentions, watchers, full history | Attachment over 25 MB → blocked | "File too large. Maximum 25 MB." |
| F3 | My Work lists my tasks, projects, favourites, watched items; every person with a Work login sees their tasks whatever their mode | Background-mode person → sees Work only, never Monitoring | — |
| F4 | Task ID made from project code: P004-TSK-019 | Standalone task → TSK-0019 with no project part | — |
| F14 | Work dashboard opens with the counts for projects the user can see | No projects → "No projects yet. Create one." | — |
| F15 | Open a task → header shows breadcrumb and Start / Complete; task alerts show as browser notifications if the user allows them | Browser notifications blocked → in-app only | — |
| F5 | Views: list, board, table, Gantt; save filtered views | — | — |
| F6 | Template with boards, tasks, estimated time, day offsets, default assignee role; project from template copies it; save project as template; starter library | Template changed later → existing projects unchanged (snapshot copy) | — |
| F7 | Recurring tasks: daily, weekly, monthly, yearly, or every N days after completion | Recurrence ends → no new copies | — |
| F8 | Custom fields, task types, skills, dependencies (blocked by), set parent | Circular dependency → blocked | "This would make the task depend on itself." |
| F11 | Timesheet filled from tracked activity → employee confirms → approver approves | Approver on leave → anyone in the approver role can approve | "Couldn't submit. 2 days have no entries." |
| F12 | Employee daily self-report and end-of-day report, if switched on | — | — |
| F13 | Archive projects and tasks; feedback on finished tasks; org chart | — | — |

### 7.G Task timer and the task-vs-activity check

| # | Normal | Edge | Failure screen |
|---|---|---|---|
| G1 | Employee presses Start on a task → running-task bar shows it everywhere in Work → Pause stops only the task timer → Stop ends it; starting another task stops the first | Browser closed or PC switched off → if "Pause when idle" is on for that task, the timer pauses like any idle time; if it is off, the timer keeps running regardless of the PC until the safety stop (G9); deactivated person → timer stops | "Couldn't start the timer. Check your connection." |
| G2 | Manager sets expected apps and websites on a project or task (task list adds to the project list) | No list → check shows "No expected list" and raises no flags | — |
| G3 | For each timer period, each app used is checked: on the task's expected list → fine; on the team's or company's allowed productivity list but not expected → off-task after the longer limit; on no allowed list → off-task after the short limit | Person has no PC, or check switched off → no flags; Private time inside a timer period → shown as Private, not off-task; employee-owned PC → only the work account counts | Report: "Check not available: no PC assigned." |
| G4 | From the report, manager accepts a flagged app for this time only, or adds it to the task's expected list | Accepted once → only that one flag clears | — |
| G5 | Estimated vs actual hours per task and group; alert when actual passes estimate by a set % | No estimate → no alert | — |
| G6 | Untagged time → product suggests a task → employee confirms in one click | No good match → no suggestion | — |
| G8 | Company default "Pause timer when idle" on or off → overridden per project → overridden per task; idle uses the same idle minutes as monitoring; timer resumes when activity returns | Task set to "Don't pause when idle" and forgotten → stops at the safety limit (G9) | — |
| G9 | Timer passes the limit → stops → flag on the task and in the reconciliation report; employee sees it next time they open Work | Employee really worked 11 hours → manager can edit the time with a logged reason | Employee: "Your timer on P004-TSK-019 stopped automatically after 10 hours." |
| G7 | Admin switches the check off for a person (logged); automatically off for Work-only people and people without a Personal or Multi-user PC | Switched back on → applies from that moment, not to the past | — |

### 7.H Billing (version 1 part)

| # | Normal | Edge | Failure screen |
|---|---|---|---|
| H1 | Client records with contacts, address, tax IDs, currency, terms; billable switch per project and task | Client with projects can't be deleted → archive | "This client has projects. Archive it instead." |
| H2 | Rates per client, project, role or person with start dates; manual exchange rates with history | Two rates apply → most specific wins (person → role → project → client) | — |
| H3 | Budgets in hours or money with burn-down; alert when over budget | Budget changed mid-project → history kept | — |

### 7.I Reports

| # | Normal | Edge | Failure screen |
|---|---|---|---|
| I1 | Pick a standard report → filter by person, team, location, Area, project, task, date → view → download Excel or PDF | Over 100,000 rows → sent by email when ready | "This report is large. We'll email it to you." |
| I2 | Schedule any report daily, weekly or monthly to chosen people | Recipient leaves → removed from the schedule automatically | — |
| I3 | Weekly scorecard per person for managers | — | — |

### 7.J Security, sign-in and settings

| # | Normal | Edge | Failure screen |
|---|---|---|---|
| J1 | One sign-in for monitor.daydesk.in and work.daydesk.in | Work-only user → Monitoring link hidden | — |
| J2 | Two-factor per role; on by default for Super Admin and roles with sensitive rights | Lost phone → backup codes (§5.7) | "Code incorrect. 2 tries left." |
| J3 | 3 wrong passwords on the DayDesk site → email to the account owner; standard lock-out rules apply | — | "Too many tries. Try again in 15 minutes." [per standard] |
| J5 | Retention set per data type within the ranges in section 9; data past the window deletes itself daily | Shortening retention → warning shows how much will be deleted tonight | "This will delete 14 months of screenshots tonight. Type DELETE to confirm." |
| J6 | Audit trail lists who did what and when, including every live view and media export | — | — |
| J7 | Unpaid: 7 days' grace with reminders → dashboard locks → capture stops 15 days later; paying unlocks at once | Product Admin marks paid → unlock within 1 minute | Customer: "Your account is locked for non-payment. Contact DayDesk." |
| J8 | Each user can connect their own AI assistant (MCP) if their role allows, audited (§22) | — | — |
| J10 | Super Admin opens a screenshot → "Blur" → types a reason → saved blurred; original is not kept | Blur cannot be undone → confirm step | "Couldn't blur. Try again." |
| J9 | Phone browsers show tasks, reports and alerts; live view and screenshots say "Open on a computer" | — | "Live view works on a computer only." |

## 8. What DayDesk will not do (non-goals)

**Never, in any version (from the brief):**
1. No payroll, pay runs or cost-of-time calculations.
2. No reading of email or chat-app content.
3. No recording of the keys typed; only counts.
4. No microphone, room sound or webcam.
5. No manager mobile app (phone browsers work, without live view and screenshots).
6. No self-serve sign-up, free trial or payment gateway.
7. No client login; no Google or Microsoft user sync.
8. No Mac or Linux program; Windows 10 and 11 only.

**Superseded lines of the old register** (kept here so nobody builds them by mistake): F028 and F183's first wording (replaced by the User ID + email code uninstall), F031 (timer lives in the Work site; idle-pause is G8), F049 (replaced by the full console F197), F100's "unique per tenant" User ID (replaced by §7.3), F143's separate billing module (billing lives inside Work), F181 and F203's "per employee" wording (now per PC and per Work user), F193's 30 minutes (now 4.5 + 5 minutes), F206's admin.daydesk.in (now §24 address), F025's employee indicator (never shown).

**Not in version 1 (version 2, months later, owner 17 Dec 2026):** remote lock and remote control from live view (D7) · office vs remote and branch comparison (D9) · focus time, meeting and AI-tool usage reports (D16) · leaderboard and badges (D20) · focus mode (E4) · manager nudge messages (E7) · workflow rules, auto-assign and SLA targets (F9) · planning, capacity, workload views and resource requests (F10) · ready-to-bill, invoices with GST preset, quotes, expenses and collections (H4) · AI-written weekly digest (I4) · office-internet-only sign-in (J4).

Version 1 billing therefore stops at clients, rates and budgets; no invoices go out of DayDesk.

## 9. Data retention (how long data is kept)

Each customer picks a rolling window per data type; data older than the window deletes itself every night. Nobody deletes captured data by hand (Q24).

| Data type | Customer can pick | Default |
|---|---|---|
| Screenshots and their screen text (OCR) | 1 to 5 years | 3 years |
| Recordings | 6 months or 1 year | 6 months |
| Activity: time, apps, websites, typing and mouse counts | 1 to 5 years | 5 years |
| Printed-page images and scans | 1 to 5 years | 1 year |
| Clipboard log (if switched on), its own setting | 1 to 5 years | 3 years |
| USB, network history, failed sign-ins, location snapshots, print and scan logs | 1 to 5 years | 3 years |
| Audit trail | Fixed 5 years, cannot be shortened | 5 years |
| Work data (projects, tasks, timesheets, billing) | Not on a rolling window; kept while the customer is active; after cancellation per the standard | — |

(Owner, 21 Dec 2026, Q32 to Q36.) Screenshot history length does not change the price (F196); the Product Admin console shows storage used per customer.

## 10. Notifications

Email is sent through Resend. In-app notifications show a bell count.

| Notification | To | Email | In-app |
|---|---|---|---|
| Invitation, password reset, sign-in codes | The person | Yes | — |
| Uninstall approval code | The chosen approver | Yes | — |
| Uninstall attempt, tampering, PC silent 15 minutes | Roles set on the alert | Yes, instant | Yes |
| Other alerts (late login, long idle, unproductive apps, failed PC sign-ins, unmatched Windows account, possible other user, over budget, task over estimate, over-break) | Roles set on each alert type | Urgent instant, the rest in one daily email | Yes |
| Manager daily summary (F036) | Managers who switch it on | Yes | — |
| Scheduled reports | Chosen people | Yes, with file | — |
| Wrong DayDesk password 3 times | The account owner | Yes | — |
| Seats waiting, seat request approved | Super Admin; Product Admin | Yes | Yes |
| Non-payment reminders and lock | Super Admin | Yes | Banner |
| Data export ready | Super Admin | Yes | Yes |
| Task assigned, @mention, due soon, timesheet to approve | The person | Yes (can be switched off per person) | Yes, plus browser notifications (F176) |
| Product Admin banners | All or chosen customers | — | Banner |
| Interactive-mode warnings, idle prompt | The employee | — | Pop-up on the PC |

**Rule:** a person in Background mode never receives any monitoring email, notification or pop-up. If they have a Work login they receive Work notifications only (Q40).

## 11. Integrations and outside services

| Service | Used for | Decided in |
|---|---|---|
| Supabase (Mumbai) | Database, sign-in, file storage by default | Standard default |
| Vercel | Hosting both sites and the console | Standard default |
| Resend | Email | Standard default |
| Sentry | Error tracking | Standard default |
| Live video relay (WebRTC with a relay server; Cloudflare TURN proposed) | Live view; Stage 3 measures cost per live-view hour; the Product Admin console shows live-view hours per customer (R15) | Stage 3, test #1 |
| File storage supplier (Supabase Storage or Cloudflare R2) | Screenshots, recordings, page images | Stage 3 cost check |
| AI provider | Screen text reading (OCR) and smart features | Stage 3 |
| Windows code-signing certificate | Installer trusted by Windows and antivirus | Stage 3 |
| AI connector (MCP) | Users connect their own AI assistant (§22) | Standard |

No payment gateway. No Google or Microsoft sync.

## 12. Scale and rules

1. **Built for:** up to 5,000 monitored PCs per customer and 1,000 customers; larger set up specially (F194).
2. **Year 1:** the pilot client plus customers after go-live; numbers not given (open question Q-5).
3. **Live view load:** at most 25 live streams per customer at once; each viewer 1 screen, or 4 with a button (F195).
4. **PCs:** Windows 10 and 11. One installer per customer. Offline store 7 days (F189).
5. **Browsers:** current Chrome, Edge, Firefox, Safari; phone browsers for Work, reports and alerts.
6. **Language and region:** English only; each location has its own time zone, default Asia/Kolkata, and its reports use it (R14); amounts in ₹ by default; phones +91.
7. **Legal basis for monitoring:** as recorded in the approved brief, section 8.2. Each customer confirms its lawful basis in writing when it is set up.
8. **Audit:** every live view, media export, setting change, check switch, uninstall attempt and Product Admin access is logged (§10).

## 13. Decisions made in this stage

| Date | Decision | Why | Options rejected |
|---|---|---|---|
| 16 Dec 2026 | Pilot start April 2027 (working date 1 Apr) | 16 days was not enough | 1 Jan 2027 |
| 17 Dec 2026 | User ID unique across DayDesk; username editable and product-wide; Organisation ID product-wide | §7.3 and §5.1 are non-negotiable | F158 / F100 "unique per customer" |
| 17 Dec 2026 | Uninstall approver's User ID only picks who gets the code; the email code is the proof; same customer only; limited tries | Keeps §7.3 "not proof of identity" | User ID as the proof |
| 17 Dec 2026 | Three PC types: Personal, Shared, Multi-user | Owner's real cases | One PC type with switches |
| 17 Dec 2026 | Personal PC credits the assigned person for all activity (company-owned); updated 21 Dec by A4: the PC page shows the signed-in Windows user; employee-owned PCs monitor only the work account | Owner: "Windows account is not a matter", then A4 | Match Windows account on company PCs |
| 17 Dec 2026 | Multi-user PC: each Windows account tied to one person with own mode; method chosen in Stage 3 | Owner wants per-person tracking; mechanism unproven | Per-person installer as the only method |
| 17 Dec 2026 | Areas under Locations, separate from Teams; both kept | Places and reporting lines differ | One combined list |
| 17 Dec 2026 | Access = teams OR viewing scope; role decides actions | Owner, Q14, Q15 | Teams AND scope |
| 17 Dec 2026 | Typing speed, click rate, mouse activity shown separately; no blended score | Counts only, no key content | Combined speed score |
| 17 Dec 2026 | Nobody deletes captured data by hand; only retention deletes | Evidence must be trustworthy | Super Admin delete |
| 17 Dec 2026 | Media export is a right granted per role, logged | Owner, Q25 | Super Admin only |
| 17 Dec 2026 | Two versions only; 11 stories moved to version 2 | Owner's list | Milestones as versions |
| 17 Dec 2026 | Live view fallback: labelled screenshot every 2 to 3 seconds | Keeps pilot alive if video fails | No fallback |
| 21 Dec 2026 | Retention ranges and defaults (section 9) | Owner, Q32 to Q36 | Claude's 90-day defaults (Round 3, old project) |
| 21 Dec 2026 | No live-watch indicator, ever; F025 indicator line deleted | Owner, Q37 | Indicator |
| 21 Dec 2026 | Extra PCs "Waiting for seat"; Multi-user PC billed once | Owner, Q38, Q39 | Silent capture; per-person billing |
| 21 Dec 2026 | Background-mode people get no monitoring messages | Owner, Q40 | — |
| 21 Dec 2026 | Product Admin: no live view; media only with 24-hour support access | Owner, Q41; §10.3 allows audited access | Access any time (F192 as first written) |
| 21 Dec 2026 | Background mode falls back to "DayDesk Agent" in the Programs list if hiding is unsafe | Antivirus would flag a fully hidden program | Hide at any cost |
| 21 Dec 2026 | Task timer idle-pause is a company setting, changed per project and task | Calls and away-from-screen work | Never pause; always pause |
| 21 Dec 2026 | 1-minute screenshots allowed with any retention | Owner: "stick to the plan"; risk: about ₹200 of ₹750 per screen at 1 minute for 5 years | Limit to 1 year |
| 21 Dec 2026 | Screenshot and capture settings follow person or PC and location, not team | Owner, R7 | Team level |
| 21 Dec 2026 | Super Admin can blur one screenshot with a logged reason | Accidental sensitive capture; nothing deleted | Delete |
| 21 Dec 2026 | Live view: pop-up at 4.5 minutes, ends at 5 | Owner, R10 | 30 minutes (F193 as first written) |
| 21 Dec 2026 | Timer safety stop at a customer-set limit, default 10 hours | Forgotten timers | None |
| 21 Dec 2026 | Private time daily limit, default 60 minutes, alert beyond | Stops all-day Private time | Unlimited |
| 21 Dec 2026 | Time zone per location | Branches outside India | One time zone per customer |
| 21 Dec 2026 | No live-view limit; cost measured in Stage 3; hours shown in console | Owner, R15 | Hour allowance now |
| 21 Dec 2026 | **Owner-rule exception:** the owning company's registered legal name may appear only in the Windows code-signing certificate (publisher field and certificate details). It appears nowhere else: not on screens, emails, copy, sample data, documents or the installer's own text | A certificate is issued only to a registered entity, and no other entity exists | New legal entity (owner can't register one); unsigned program (warnings, antivirus blocks) |
| 21 Dec 2026 | Idle-pause of task timers works the same in Background and Interactive mode | Owner, A1. Risk: a Background employee may notice the timer pausing when away | Interactive only |
| 21 Dec 2026 | Clipboard logging is a company switch, off by default, storing time, person, PC and copied text, with its own retention | Owner, A2 | Always on; content never stored |
| 21 Dec 2026 | "Silence alerts for today" per location instead of a holiday calendar | Owner, A3 | Holiday calendar (rejected earlier) |
| 21 Dec 2026 | Product Admin media access needs 24-hour support access (Q41 kept; reverses F192's "any time") | Owner, A7 | Any time |
| 21 Dec 2026 | Speaker sound in live view only, company switch, muted by default | Owner, A8 | Sound in recordings |
| 21 Dec 2026 | Location snapshots from first activity to midnight, company switch, off by default | Owner, A12 | All day; work hours only |
| 21 Dec 2026 | No accent-colour picker; subscription invoices made outside DayDesk, monthly in advance, due in 7 days; data kept 90 days after cancellation then deleted | Owner, A14 to A16 | — |
| 21 Dec 2026 | Every PC has two settings: PC use (Personal, Multi-user, Shared) and ownership (Company-owned: all accounts; Employee-owned: chosen work accounts only, screenshots and activity only) | Owner, A4: privacy on employees' own PCs, including shared work accounts on own PCs; updated: all features inside the work account if Stage 3 proves they can be limited to it | One list of PC types |
| 21 Dec 2026 | Mode and capture settings follow person → role → location → company; never team | Owner, A6: people move between teams | Team level |
| 21 Dec 2026 | Viewing scope per person with extra and excluded people; no per-person permission exceptions (new role instead) | Owner, A9 | Permission exceptions |
| 21 Dec 2026 | Off-task check in two tiers: allowed-but-not-expected apps (default 10 minutes) and apps on no allowed list (default 2 minutes) | Owner, A10 | One limit |
| 21 Dec 2026 | Multi-user PC: only the account in use counts, not accounts left signed in behind it | Owner, A17 | Every signed-in account |
| 21 Dec 2026 | Teams are kept for allowed-app lists, off-task limits, site blocking and shifts; never for mode or capture | Owner accepted counter-argument | Role-based app lists |
| 21 Dec 2026 | Short off-task limit default 2 minutes; employees don't see their own typing speed or click rate | Owner, 21 Dec 2026 | 5 minutes; showing speed |
| 21 Dec 2026 | Live view: real video for one PC (one monitor) at a time; the 4-tile view uses screenshots every 2 to 3 seconds | Owner, 21 Dec (Feasibility thread): avoids several live streams per viewer | Four live streams |
| 21 Dec 2026 | Rules get a full scope picker (company, locations, Areas/counters across locations, teams, people, exclusions), validity (date, indefinite, conditional) and a full action list (location now, one screenshot, screenshots for X minutes, recording, notify people, notify employee) | Owner, 21 Dec (Feasibility thread) | Fixed applicability fields |
| 21 Dec 2026 | One scope-picker component for both rules and per-person viewing scope | Same choices in both places; less to build and learn | Two pickers |
| 21 Dec 2026 | Console address follows §24: product.admin.console.daydesk.in | Standard v8.1 | admin.daydesk.in (F206) |

## 14. Open questions

| # | Question | Why it matters | Blocks build | Who answers | Raised |
|---|---|---|---|---|---|
| Q-1 | Yearly discount % | Quotes | No | Owner | 16 Dec 2026 |
| Q-2 | Success measures (KPIs) for the pilot | Tells us if DayDesk works | No | Owner | 16 Dec 2026 |
| Q-3 | Is daydesk.in owned? Trademark check | Brand, addresses | No | Owner | 16 Dec 2026 |
| Q-4 | Exact pilot start day (working date 1 Apr 2027) | Release plan | No | Owner | 17 Dec 2026 |
| Q-5 | Expected customers and PCs in year 1 | Cost per PC in Stage 3 | No | Owner | 21 Dec 2026 |
| Q-6 | How a Multi-user PC ties Windows accounts to people | Must work in Background mode without the person's password | No (Stage 3 test) | Stage 3 | 17 Dec 2026 |
| Q-7 | Live video tool and cost | Riskiest feature | No (Stage 3 test #1) | Stage 3 | 16 Dec 2026 |
| Q-8 | Storage supplier and cost at 1-minute screenshots, 5 years | Margin at a flat price | No (Stage 3) | Stage 3 | 17 Dec 2026 |
| Q-9 | AI provider for screen text (OCR) | OCR is built only if cost passes | No (Stage 3) | Stage 3 | 16 Dec 2026 |
| Q-10 | ~~Which name will the code-signing certificate show?~~ **Closed 21 Dec 2026:** the owning company's registered legal name, on the certificate only (see decisions) | — | No | Owner | 21 Dec 2026 |
| Q-11 | Can Background mode stay out of the Windows Programs list? | Owner wants it fully invisible | No (Stage 3) | Stage 3 | 21 Dec 2026 |
| Q-13 | Content of the starter templates (4 boards' task lists and the required-fields popup were never written) | Claude Code would otherwise invent it | No (write in Stage 4) | Owner + Studio | 21 Dec 2026 |
| Q-14 | Support process outside the product (email or WhatsApp, who answers, response times); in-app Help button was rejected (F198) | Customers need a way to get help at go-live | No (go-live) | Owner | 21 Dec 2026 |
| Q-15 | Which features can be limited to one Windows account on an Employee-owned PC (USB, network, location, print and failed sign-ins are machine-wide by nature) | Anything that can't be limited is switched off on those PCs | No (Stage 3 test) | Stage 3 | 21 Dec 2026 |
| Q-12 | Which design prototype to use | Stage 4 starting point | No | Owner | 16 Dec 2026 |

All proposals earlier marked "" were confirmed by the owner on 21 Dec 2026.

## 15. SaaS standard check

| Rule | Status |
|---|---|
| §1.1 Priority (data-protection) [NN] | Met as recorded in the brief, section 8.2 |
| §5.1 Username [NN] | Met: product-wide, editable |
| §6.2 Default roles | Met: Super Admin, Admin, Manager, Employee, View Only, editable |
| §7.3 User ID [NN] | Met: product-wide, fixed; old F158/F100 lines replaced |
| §8.2 Five Masters | Met: Location (with Areas), User, Role, Template, Terminology |
| §10.3 Product Admin access in tenant trail | Met, and stricter for media (section 13) |
| §16 Industry neutrality [NN] | Met: no industry words built in; Area renamable per customer |
| §24 Product Admin Console (v8.1) | Address follows §24 |
| [DEFAULT] overrides | None yet; moving file storage off Supabase (Stage 3) would be one, to be recorded in 05-decisions.md |
