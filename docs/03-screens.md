# docs/03-screens.md

Changelog: v1.3 (23 Dec 2026): public edition. Wording about Background mode follows 06-build-plan.md section 1.

| | |
|---|---|
| Product | DayDesk (DD) |
| Document | Screen list and screen behaviour (Branding & UI/UX Design, screen-list part) |
| Version | 1.3 |
| Date | 23 Dec 2026 |
| SaaS standard followed | v8.1 (16 Dec 2026) |
| Status | Approved by the owner, 22 Dec 2026 |
| Frozen prototype | Version `1797927072-f0de` (22 Dec 2026). Source: `prototype/src/`, 13 files. Amounts of money in it are samples |

---

## 1. How to use this document

1. This document says what is on every screen a customer's people see: 82 screens, the windows on the employee's device, and the extra sign-in screens the standard needs.
2. **Looks:** the frozen prototype wins. Copy it; don't redraw it (04-architecture.md section 23).
3. **Behaviour:** this document wins over the PRD only where section 18 lists a change. Everything else follows 01-prd.md section 7.
4. **Not in the list below:** the Product Admin Console. It is a separate, plain site with its own sign-in (standard §24, 04-architecture.md section 7). Stories A1, A7, A8 and B8 live there. It isn't linked from any customer screen.
5. Nothing here needs a question to the owner before it can be built. Every choice the Studio made was approved with the document on 22 Dec 2026.
6. Names, numbers and dates in the prototype are made-up data for Demo Exports Private Limited. They become its sample data and are never fixed text in a screen.

---

## 2. Design rules

1. Colours, sizes, lines and fonts come only from `tokens.css` and `console.css`. No other colour is written anywhere.
2. Text is Source Sans 3. Every number, time, date, ID, code and shortcut is Source Code Pro.
3. One accent, copper: #B04F27 in light view, #E2804F in dark view. Used only for the main button, the active menu mark, the selected tab's top line, the first figure's top line, count pills, links, the focus ring and live marks.
4. Square corners, lines instead of shadows, small uppercase labels.
5. Status always has a shape **and** a colour **and** a word: solid dot, half dot, diamond, ring.
6. Light and dark views both work on every screen. The moon or sun at the bottom of the menu switches, and the choice is remembered on that device.
7. One main (copper) button per screen or pop-up. A delete button is never the main button.
8. Dates are written 21 Dec 2026, times 15:02 (24-hour), lengths of time 7h 50m, money ₹20,250. All follow the time zone of the location they belong to.
9. No button does nothing. No "coming soon" screens.

---

## 3. The frame around every screen

### 3.1 Left menu, the bar (64 px, dark)

The owner chose this menu on 26 December 2026, out of five. `prototype/src/menu.js` and `menu.css` draw it.

1. **Monitor** and **Work** at the top: only what the company has bought and the person's role opens. A click opens the first page there.
2. At the bottom: **Settings** (hidden for employees), **Me** with an orange number for the person's own alerts, the switch between light and dark view, and Sign out.
3. The area that the page belongs to is marked. On a phone Monitor, Work and Me also open their first page, but the menu stays, so that the right page can be chosen.

### 3.2 Left menu, the list (232 px, dark)

At the top the name of the area, and below it the address, the company's name or the person's name. Then every page of that area, in groups with a name. Nothing folds, and a group shows only if the person's role can open a page in it. In Settings the list begins with All settings. An orange number waits for the person; an outlined one only counts.

**Icons only.** The button beside the area's name shrinks the bar and the list to 48 px each, with nothing but icons and numbers. The name of an icon comes beside it under the mouse and for the keyboard. The same button brings the names back. The device remembers the choice. A phone always shows the whole menu, because it slides over the page there.

A page of one record lights its list: One location lights By location, One project lights Projects.

| Monitor | Pages |
|---|---|
| Overview | Yesterday's summary, Working now, Live view, Alerts (count of new) |
| People | People, Anomalies and risk, Targets, Typing and mouse |
| Screens | Screenshots, Recordings, Screen text |
| Devices | All Devices (count needing attention), By location, Uninstall requests |
| Logs | Print jobs; Scans, USB, clipboard; Network; Location snapshots; Failed sign-ins |
| Reports | Standard reports, Scheduled emails (how many), Weekly scorecard |

| Work | Pages |
|---|---|
| Overview | Dashboard, My Work (count of open tasks), Org chart and archive |
| Projects | Projects (how many), All tasks, Recurring and checklists |
| Time | Timesheets (count to approve), Daily report, Untagged time, Task vs activity (count of open flags), Estimated vs actual |
| Clients | Clients, Budgets |
| Reports | Same as Monitor |

| Both | Pages |
|---|---|
| Me | My Day, My alerts and disputes (count of new), My profile, AI Assistant, Support |

Reports, Me and Settings are the **same pages** from both modules. Reports keeps the list of the module the person came from; Me and Settings have a list of their own.

### 3.3 Top bar (48 px, dark), left to right

1. Company short name, then where you are (for example Settings › Monitoring › Rules).
2. Search. "Search people, devices, tasks" for people who can open Monitor; "Search tasks" for everyone else. Shortcut Ctrl K.
3. Location selector with short names. Shown only to people who can see more than one location. Changes every Monitor list at once.
4. Clock, ticking, in the chosen location's time zone.
5. Refresh. Reloads the data on screen and keeps filters, open panels and scroll position.
6. Running task: time and Pause, only while a task timer runs.
7. Settings (gear), hidden for employees.
8. Bell with a count. Opens a side panel; clicking an item opens its screen. Items are kept 90 days.
9. Profile: name and employee ID ("Meera · DEX-0109"), role, My profile, Sign Out.

### 3.4 Bars under the top bar

1. "New update available" with an Update button, when a new version is live.
2. Announcement banners from DayDesk, newest on top, closed by the person. **A banner never mentions monitoring, capture or devices being watched,** because employees see it too.
3. The running-task bar, on every Work page while a timer runs.
4. Above the others, while the reader's own Private time is on: "Private time is on. Nothing is captured on DEV-031: no screenshots, apps, typing or live view.", since when, that no time can be logged on a task, and how to end it. On every page, only for that person, with no way to close it. It goes when Private time ends, or when the device is out of contact for 2 minutes, because nobody knows then whether it is still on.

---

## 4. Four states and shared behaviour

| State | What shows |
|---|---|
| Normal | The screen as in the prototype |
| Loading | Grey blocks in the final shape, never a full-page spinner |
| Empty | One line saying what is missing, plus the one button that fixes it, if there is one |
| Error | A red bar with the text in section 7, "We've logged it for support.", and Try again |

1. **Lists:** 50 rows a page with Previous and Next. The order is the prototype's. Column headers don't sort in version 1.
2. **Saving:** the button shows "Saving…", then a small message at the bottom for about 2.5 seconds. On failure the form stays open with everything typed.
3. **Field errors** sit under the field, in words that say how to fix it.
4. **Undo instead of "are you sure"** for anything that can be reversed. A confirm pop-up only for things that can't: deleting a rule, shortening retention, blurring a screenshot, handing over Super Admin.
5. **A button the role can't use is hidden,** not greyed. Greyed is only for a choice blocked by a setting, with the reason beside it.
6. **A page the person can't open** never says "no access". An employee lands on their first page. Anyone else who opens a closed Settings page lands on Settings. A Monitor page that needs a sensitive right shows "Your role doesn't have this right" to managers, because they know Monitor exists.
7. Pop-ups close with Escape, the cross or Cancel. Leaving with unsaved typing asks once.
8. Everything works by keyboard, with a visible focus ring.

---

## 5. Every role's journey

**What** a person can do comes from their role. **Where** (which people and devices) comes from their teams and viewing scope. Customers can add their own roles.

| Role | Starts with | Lands on |
|---|---|---|
| Super Admin | Everything. Background mode. Two-factor on | Monitor, Yesterday's summary |
| Admin | Everything except subscription, support access, full export, handover and retention. Interactive. Two-factor on | Monitor, Yesterday's summary |
| Manager | Their teams and scope. Screens, live view and recordings only once the Super Admin grants them. Interactive. Two-factor on | Monitor, Yesterday's summary |
| Branch Manager (Demo Exports' own added role) | A copy of Manager with live view granted | Monitor, Yesterday's summary |
| Employee | Own work only. Interactive, or Background if set | Work, My Work |
| View Only | Looks, never changes. No screens or live view. Background | Monitor, Yesterday's summary |

People who have both modules land there from Monitor's address, and on the Work dashboard from work.daydesk.in (S75).

**Super Admin, first day:** invitation email → username and password → two-factor → set-up checklist → locations and areas → teams → users (typed or imported) → productivity profile → download the program → devices appear as Unassigned → give each device a person.

**Super Admin, a normal day (works from anywhere):** Yesterday's summary → anyone late or missing → open a person's day → screenshots or live view if needed → alerts → subscription only when seats run out.

**Admin, a normal day:** Alerts → match unmatched Windows accounts → fix devices that are silent or waiting for a seat → add or deactivate users → adjust rules → approve an uninstall with the emailed code.

**Manager or Branch Manager:** Yesterday's summary → Task vs activity: accept or add to the list → disputes: accept or reject → timesheets to approve → Work dashboard for overdue tasks → Weekly scorecard on Monday.

**Employee, Interactive mode:** sign in → My Work → Start a task → Pause or Stop → confirm untagged time → daily report → timesheet once a week → My Day and My alerts when they want to check. On the device: tray icon, warnings, idle question, Private time (section 12).

**Employee, Background mode:** sign in → My Work → Start a task → Pause or Stop → daily report → timesheet once a week. Nothing else, and nothing on the device (section 6).

**View Only (for example an auditor):** Yesterday's summary → People → Standard reports → Download. Every button that changes something is hidden.

**A monitored person with no Work login** never signs in and has no screens.

---

## 6. What each kind of employee sees

A person in Background mode is told once, by the monitoring notice (06-build-plan.md DC-3), that the device is monitored. After that, DayDesk's screens carry no monitoring content for them, and look the same as for a person with a Work login who isn't monitored.

| Screen or text | Interactive mode | Background mode, or not monitored |
|---|---|---|
| Monitor in the menu | Hidden | Hidden |
| Settings gear | Hidden | Hidden |
| My Day, My alerts and disputes | Shown | Hidden |
| Untagged time | Shown | Hidden |
| Timesheet columns | Day, From activity, Task time, Confirmed | Day, Task time, Added by hand, Confirmed |
| My Work, today's time | "Task time only. Worked time and productivity come from monitoring." | "Time from your task timers." |
| Running-task bar | Says whether the timer pauses when the device is idle | No mention of idle |
| Idle-timer panel on a task or project | Shown | Hidden |
| Expected apps and websites | Hidden (needs the task-check right) | Hidden |
| My profile | "You can't change your own monitoring settings." | That line is absent |
| Search | Tasks only | Tasks only |
| Bell and email | Work messages, own alerts, messages from rules meant for the employee | Work messages only |
| A closed page typed by address | Goes to their first page | Goes to their first page, with no message |
| Windows on the device | Section 12 | The monitoring notice, once (DC-3) |

Rules for every new text or screen:

1. The monitoring notice says that screens may be viewed live (DC-7). No screen or message tells an employee, in any mode, that someone is watching now, has watched, or has opened their screenshots.
2. No employee sees screenshots, app or website lists, typing speed, risk scores or task-check results.
3. Apart from the monitoring notice, the words monitoring, capture, screenshot, tracked, idle and productivity don't appear on a screen, message or email a Background-mode employee can receive.
4. A task timer that pauses when the device is idle does so in both modes.
5. "Background-mode people never receive monitoring messages" (PRD section 10) means **never about themselves**. The Super Admin is in Background mode by default and must still receive alerts about others.

---

## 7. Every screen

### 7.1 The list

| # | Screen | Address in the prototype | Where | Who can open it | Stories |
|---|---|---|---|---|---|
| S01 | Yesterday's summary | `mon-home` | Monitor: Overview | Everyone except Employee | D1 |
| S02 | Working now | `mon-now` | Monitor: Overview | Everyone except Employee | D10 |
| S03 | Live view | `mon-live` | Monitor: Overview | Super Admin, Admin, Branch Manager | D5, D6, C14 |
| S04 | Alerts | `mon-alerts` | Monitor: Overview | Everyone except Employee | B6, E2, E9, E6 |
| S05 | People | `mon-people` | Monitor: People | Everyone except Employee | C1, D21, D22 |
| S06 | One person's day | `person-<User ID>` | Monitor: People | Everyone except Employee | D2, C2, C3 |
| S07 | Anomalies and risk | `mon-insights` | Monitor: People | Everyone except Employee | D17, D18, D19 |
| S08 | Targets | `mon-targets` | Monitor: People | Everyone except Employee | D12 |
| S09 | Typing and mouse | `mon-input` | Monitor: People | Everyone except Employee | C3 |
| S10 | Screenshots | `mon-shots` | Monitor: Screens | Super Admin, Admin, Manager, Branch Manager | D3, J10, C4 |
| S11 | Recordings | `mon-recordings` | Monitor: Screens | Super Admin, Admin | C6 |
| S12 | Screen text | `mon-ocr` | Monitor: Screens | Super Admin, Admin | C7 |
| S13 | All Devices | `mon-all-devices` | Monitor: devices and logs | Everyone except Employee | B1, B2, B10, A6 |
| S14 | One device | `device-<device number>` | Monitor: devices and logs | Everyone except Employee | B2, B3, B9, B10, B11 |
| S15 | One location | `loc-<location> and area-<area>` | Monitor: devices and logs | Everyone except Employee | D4 |
| S16 | Uninstall requests | `mon-uninstall` | Monitor: devices and logs | Super Admin, Admin | B7 |
| S17 | Print jobs | `mon-print` | Monitor: devices and logs | Everyone except Employee | C8 |
| S18 | Scans, USB and clipboard | `mon-peripherals` | Monitor: devices and logs | Everyone except Employee | C9 |
| S19 | Network | `mon-network` | Monitor: devices and logs | Everyone except Employee | C10 |
| S20 | Location snapshots | `mon-location` | Monitor: devices and logs | Everyone except Employee | C11 |
| S21 | Failed Windows sign-ins | `mon-signins` | Monitor: devices and logs | Everyone except Employee | C12 |
| S22 | Work dashboard | `work-home` | Work | Everyone | F14 |
| S23 | My Work | `work-my` | Work | Everyone | F3, G1, G9 |
| S24 | Projects | `work-projects` | Work | Everyone | F1, F13 |
| S25 | One project | `project-<code>` | Work | Everyone | F1, F5, G2, G8, H3 |
| S26 | All tasks | `work-tasks` | Work | Everyone | F4, F5 |
| S27 | One task | `task-<task ID>` | Work | Everyone | F2, F8, F15, G1, G2, G8, G9 |
| S28 | Recurring and checklists | `work-recurring` | Work | Everyone | F7 |
| S29 | Timesheets | `work-timesheets` | Work | Everyone | F11 |
| S30 | Daily report | `work-eod` | Work | Everyone | F12 |
| S31 | Untagged time | `work-untagged` | Work | Super Admin, Admin, Manager, Branch Manager, Employee (Interactive), View Only | G6 |
| S32 | Task vs activity | `work-check` | Work | Everyone except Employee | G3, G4, G7 |
| S33 | Estimated vs actual | `work-estimates` | Work | Everyone | G5 |
| S34 | Clients | `work-clients` | Work | Super Admin, Admin, View Only | H1 |
| S35 | Budgets | `work-budgets` | Work | Everyone except Employee | H3 |
| S36 | Org chart and archive | `work-org` | Work | Everyone | F13 |
| S37 | Standard reports | `rep-list` | Reports (same pages from both modules) | Everyone except Employee | I1 |
| S38 | One report | `report-<name>` | Reports (same pages from both modules) | Everyone except Employee | I1 |
| S39 | Scheduled emails | `rep-schedules` | Reports (same pages from both modules) | Everyone except Employee | I2 |
| S40 | Weekly scorecard | `rep-scorecard` | Reports (same pages from both modules) | Everyone except Employee | I3 |
| S41 | My Day | `me-day` | Me (same pages from both modules) | Admin, Manager, Branch Manager, Employee (Interactive) | D8 |
| S42 | My alerts and disputes | `me-alerts` | Me (same pages from both modules) | Admin, Manager, Branch Manager, Employee (Interactive) | E6 |
| S43 | My profile | `me-profile` | Me (same pages from both modules) | Everyone | J2, F15 |
| S44 | Search results | `search` | The box in the top bar | Everyone | — |
| S45 | Set-up checklist | `set-checklist` | Settings: Data | Super Admin, Admin | A2 |
| S46 | Import from spreadsheet | `set-import` | Settings: Data | Super Admin, Admin | A4 |
| S47 | Settings | `set-home` | Settings: home | Everyone except Employee | — |
| S48 | Organisation Profile | `set-org` | Settings: Company | Super Admin, Admin | A10 |
| S49 | Export all data | `set-export` | Settings: Company | Super Admin | A10 |
| S50 | Hand over Super Admin | `set-handover` | Settings: Company | Super Admin | A9 |
| S51 | Subscription | `set-subscription` | Settings: Company | Super Admin | A6, J7 |
| S52 | Location Master | `set-locations` | Settings: Company | Everyone except Employee | A3 |
| S53 | User Master | `set-users` | Settings: People | Everyone except Employee | A3, A9, B4, D22, G7 |
| S54 | Role Master | `set-roles` | Settings: People | Super Admin, Admin | B4, J2, E8 |
| S55 | Template Master | `set-templates` | Settings: Messages | Super Admin, Admin | F6, E5 |
| S56 | One message template | `tpl-<event>` | Settings: Messages | Super Admin, Admin | E5 |
| S57 | Terminology Master | `set-terms` | Settings: Company | Super Admin, Admin | A5 |
| S58 | Teams | `set-teams` | Settings: People | Everyone except Employee | A3, D13 |
| S59 | Productivity Profiles | `mon-profiles` | Settings: Monitoring | Everyone except Employee | D11 |
| S60 | Task and project templates | `work-templates` | Work | Everyone | F6 |
| S61 | Fields, Task Types and Skills | `work-fields` | Settings: Work | Everyone except Employee | F8 |
| S62 | Rates and Currencies | `work-rates` | Settings: Work | Super Admin, Admin, View Only | H2 |
| S63 | Company Defaults | `set-company` | Settings: Company | Super Admin, Admin | D15, G8, C9, C11, C14 |
| S64 | Security and Sign-in | `set-security` | Settings: People | Super Admin, Admin | J2, J3 |
| S65 | Data Retention | `set-retention` | Settings: Data | Super Admin, Admin | J5 |
| S66 | Notifications | `set-notifications` | Settings: Messages | Super Admin, Admin | E5 |
| S67 | AI Connector (MCP) | `set-mcp` | Settings: Messages | Super Admin, Admin | J8 |
| S68 | Support Access | `set-support` | Settings: People | Super Admin | A11 |
| S69 | Capture Settings | `mon-capture` | Settings: Monitoring | Super Admin, Admin, Manager, Branch Manager | C4, C5 |
| S70 | Rules | `mon-rules` | Settings: Monitoring | Everyone except Employee | E1, E3 |
| S71 | Rule editor | `rule-<ID> and rule-new` | Settings: Monitoring | Everyone except Employee | E1, E3 |
| S72 | Alert Rules | `mon-alertrules` | Settings: Monitoring | Everyone except Employee | E2 |
| S73 | Shifts and Breaks | `mon-shifts` | Settings: Monitoring | Everyone except Employee | D13, D14 |
| S74 | Audit Trail | `set-audit` | Settings: Data | Super Admin, Admin | J6 |
| S75 | Sign in | `sign-in` | Before sign-in and system pages | Anyone not signed in | J1, J3 |
| S76 | Accept an invitation | `invite` | Before sign-in and system pages | Anyone not signed in | A2 |
| S77 | Expired invitation | `invite-expired` | Before sign-in and system pages | Anyone not signed in | A2 |
| S78 | Account locked | `locked` | Before sign-in and system pages | Everyone in a locked company | J7 |
| S79 | Page not found | `notfound` | Before sign-in and system pages | Everyone | — |
| S80 | By location | `mon-places` | Monitor: devices and logs | Everyone except Employee | D4 |
| S81 | Support | `me-support` | Me (same pages from both modules) | Everyone | — |
| S82 | One productivity profile | `profile-<ID>` | Settings: Monitoring | Everyone except Employee | D11 |
| S83 | The productivity sheet | `profile-sheet` | Settings: Monitoring | Admin, Super Admin | D11 |

"Everyone" always means "everyone the role table allows, and only for the people and devices in their scope". Story codes are from 01-prd.md section 6.

### 7.2 Screen by screen

For each screen: **Address** is the page name in the prototype. Fields show their type in brackets. Buttons named here are extra to Cancel or Close, which every pop-up has. Loading looks the same everywhere (section 4).

### Monitor: Overview

#### S01 · Yesterday's summary

The first page of Monitor. It answers "how did yesterday go for the people I can see?".

- **Address:** `mon-home`. **Who:** Everyone except Employee. **Stories:** D1.
- **Top right:** Download, Working now.
- **Figures:** Worked yesterday, Average worked, Productive, Off-task flags.
- **Filters:** Everyone I can see, each team.
- **Table "People":** Person, First, Last, Worked, Idle, Productive, Day, Status.
- **Pop-up "Download":** Format (one of: Excel (.xlsx), PDF). Buttons: Download.
- One chip per team plus "Everyone I can see" filters the whole page.
- Click a row: opens that person's day. "Working now" (top right) opens the live board. "How to read the day bars" opens the legend.
- Late or missing: people whose first activity passed shift start plus grace, or who had no activity. Off-task flags link to Task vs activity.
- The day bar pairs every colour with a pattern: productive, neutral, unproductive, idle or break, private time, not captured.
- **Empty:** "No activity yesterday." **Error:** "Couldn't load the summary." with a "Try again" button.

#### S02 · Working now

Live board, one panel per location. Refreshes by itself.

- **Address:** `mon-now`. **Who:** Everyone except Employee. **Stories:** D10.
- **Top right:** Refresh.
- **Figures:** Working, Idle, Offline or not started, Time now.
- Each person shows home area, since when, worked so far and a shape plus word: Working, Idle, Offline, Private time.
- Over 5,000 people: one page per location.
- Click a person: opens their day.
- **Empty:** "Nobody has started yet today." **Error:** "Live board paused: reconnecting." with a "Try again" button.

#### S03 · Live view

A wall of the latest screenshot from each online device, grouped by the location chips.

- **Address:** `mon-live`. **Who:** Super Admin, Admin, Branch Manager. **Stories:** D5, D6, C14.
- **Top right:** Watch 4 at once.
- **Filters:** All places, each location.
- Click a tile: real live video of that one device, one monitor at a time. Two or more monitors: Screen 1, Screen 2, then "All screens" (latest screenshot of each, not video).
- "Watch 4 at once": four tiles, each with a fresh screenshot every 2 to 3 seconds. It is labelled "Screenshots", has no sound, Record or Screenshot button and does not count towards the 25 streams. Click a tile for live video; "Back to 4 screens" returns.
- Live video starts muted. Unmute works only when "Live view sound" is on in Company Defaults, else the message is "Sound not available on this device."
- Screenshot and Record buttons save to Screenshots and Recordings. Closing the view ends and saves a running recording.
- At 4 minutes 30 seconds: "Are you still watching?" with "Keep watching" (five more minutes). No answer: it closes at 5 minutes.
- Video can't connect: a fresh screenshot every 2 to 3 seconds, labelled "Screenshot only — live video unavailable".
- 26th stream: "25 live views are already open in your company. Close one and try again."
- Offline device: its tile shows "Offline · last screenshot" with the time and cannot be opened.
- Every start and stop goes to the audit trail. Nothing appears on the employee's device, in any mode.
- **Empty:** "No devices are online right now." **Error:** "Couldn't load the wall." with a "Try again" button.

#### S04 · Alerts

Everything an alert rule or rule raised, newest first.

- **Address:** `mon-alerts`. **Who:** Everyone except Employee. **Stories:** B6, E2, E9, E6.
- **Top right:** Silence alerts for today, Alert rules.
- **Tabs:** New, Disputed, Resolved, All, Disputes.
- **Tab "Disputes", table:** Dispute, Person, Alert, Their comment, Status.
- Click an alert: side panel with details, notes, "Mark resolved", "Add a note" and "Open timeline". View Only can read but not act.
- "Silence alerts for today" (per location) stops late, missing and long-idle alerts until midnight; the button becomes "Undo". Logged.
- Disputes tab: Accept or Reject an employee's dispute. Both ask for nothing more and tell the employee in the app.
- The same alert repeating is grouped, one per 10 minutes.
- **Empty:** "No alerts. Alert rules decide what raises one." **Error:** "Couldn't load alerts." with a "Try again" button.

### Monitor: People

#### S05 · People

One row per monitored person for the chosen day.

- **Address:** `mon-people`. **Who:** Everyone except Employee. **Stories:** C1, D21, D22.
- **Top right:** a day picker, Download.
- **Table "Activity":** Person, Mode, Location, devices, Worked, Idle, Private, Productive, Typing, Now.
- Managers appear too and see their own row. People marked "not monitored" are hidden, with a line saying how many.
- Click a row: opens that person's day. Download gives Excel or PDF.
- **Empty:** "No monitored people in your teams or scope." **Error:** "Couldn't load people." with a "Try again" button.

#### S06 · One person's day

Timeline and totals for one person and one day.

- **Address:** `person-<User ID>`. **Who:** Everyone except Employee. **Stories:** D2, C2, C3.
- **Top right:** a day picker, Screenshots, Download.
- **Figures:** Worked, Idle, Productive, Private time.
- **Tabs:** Screen, Keyboard, Mouse.
- **Table "Apps and websites":** App or website, Group, Window / address, Time.
- **Table "Last 7 days":** Day, Worked, Productive.
- **Tab "Screen", table:** Day, Worked, Prod..
- Screen, Keyboard and Mouse tabs change what the timeline shows. Several devices: one timeline, with the device named on hover.
- Apps and websites lists each app or full web address, its group and time. A device with private accounts: only the work Windows accounts.
- "Screenshots" opens Screenshots already set to this person and day; hidden without that right.
- Gaps show "Not captured" or "No data: device offline", never zero.
- **Empty:** "No activity for this day." **Error:** "Couldn't load this person's day." with a "Try again" button.

#### S07 · Anomalies and risk

Patterns worth a look. A person decides; nothing changes hours or pay.

- **Address:** `mon-insights`. **Who:** Everyone except Employee. **Stories:** D17, D18, D19.
- **Table "Risk score per person":** Person, Score, Main reasons.
- Possible other user: one-person and multi-user devices only, after 30 days of history.
- "Mark app as allowed" stops an accessibility tool being flagged as a jiggler.
- The risk score has three words beside it: Fine (0 to 40), Watch (41 to 60), Review (over 60).
- **Empty:** "No flags this week." **Error:** "Couldn't load this page." with a "Try again" button.

#### S08 · Targets

Expected worked and productive hours, and monthly task targets, against what happened.

- **Address:** `mon-targets`. **Who:** Everyone except Employee. **Stories:** D12.
- **Top right:** Add a target.
- **Table "Hours":** Person, Worked, vs target, Productive, vs target.
- **Table "Task-completion targets":** Who, Target, On time, Late, Missed, Status.
- **Pop-up "Add a target":** For (one of: A person, A team, A role (task targets only)); Who (pick from the list); Worked hours a week (number); Productive hours a week (number); Task-completion target (optional) (text). Buttons: Save.
- No target set: the column is hidden in every report.
- **Empty:** "No targets set. Columns stay hidden until you add one." **Error:** "Couldn't load this page." with a "Try again" button.

#### S09 · Typing and mouse

Typing speed, click rate and mouse-active time per person for a chosen period.

- **Address:** `mon-input`. **Who:** Everyone except Employee. **Stories:** C3.
- **Top right:** period: Today, 1 day, 7 days, 10 days, 30 days, All time, Custom.
- **Table "Per person":** Person, Typing speed, Click rate, Mouse active, Key presses.
- Counts only. DayDesk never records which keys were pressed.
- Employees never see their own typing speed. Under 5 typing minutes shows "—".
- **Empty:** "Not enough typing in this period to show a speed." **Error:** "Couldn't load input counts." with a "Try again" button.

### Monitor: Screens

#### S10 · Screenshots

Thumbnails for one person, one day, one hour at a time.

- **Address:** `mon-shots`. **Who:** Super Admin, Admin, Manager, Branch Manager. **Stories:** D3, J10, C4.
- **Top right:** a person picker, a day picker, Export.
- **Pop-up "Export screenshots":** What (one of: This hour (screenshots), This day (screenshots), This day (screenshots + recordings)); Format (one of: Zip of images, PDF contact sheet). Buttons: Export.
- Day replay: a scrubber of the day's hours; Previous hour, Play this hour, Next hour.
- Tile notes: "No screenshot: screen locked"; private time shows no picture.
- Open a picture: full size with the screen number, device, app and screen text (only with the screen text right).
- "Blur this screenshot" (Super Admin only): asks for a reason, warns it can't be undone, keeps no original, writes to the audit trail.
- Export needs the media export right and is always logged.
- **Empty:** "No screenshots for this day." **When that situation happens:** "Screenshots older than 3 years are deleted under your retention setting." **Error:** "Couldn't load this page." with a "Try again" button.

#### S11 · Recordings

Clips saved by a rule or by Record in live view.

- **Address:** `mon-recordings`. **Who:** Super Admin, Admin. **Stories:** C6.
- **Table "Recordings":** Clip, When, device, Person, Length, Why, Recorded by.
- Columns say why it was recorded (rule name or button) and by whom. Never contains sound.
- **Empty:** "No recordings yet. Rules or the Record button in live view create them." **When that situation happens:** "Recording failed: device went offline." **Error:** "Couldn't load this page." with a "Try again" button.

#### S12 · Screen text

Search box over text read from screenshots and recordings. A result opens that screenshot with the word marked.

- **Address:** `mon-ocr`. **Who:** Super Admin, Admin. **Stories:** C7.
- **Table "Results":** When, Person, device, Text found.
- **Empty:** "No screen text matches." **When that situation happens:** "Screen text not available for this screenshot." **Error:** "Couldn't load this page." with a "Try again" button.

### Monitor: devices and logs

#### S13 · All Devices

Every device, one panel per location.

- **Address:** `mon-all-devices`. **Who:** Everyone except Employee. **Stories:** B1, B2, B10, A6.
- **Top right:** Download installer, Request seats.
- **Filters:** All, One person, Several people, Shared, Unassigned, Waiting for seat, Offline.
- **Table "One table per location":** Device, Name, Area, Use, Ownership, Who, Status, Last seen (always with its day), Version.
- **Pop-up "Download the DayDesk program":** Or send a per-person install link (multi-user devices) (pick from the list): The link ties the Windows account it is installed under to that person. Buttons: Copy per-person link, Download installer.
- **Pop-up "Request seats":** Extra monitored device seats (price / month each) (number): Used by one person or several people; Extra shared device seats (price / month each) (number): Only for devices set up as Shared; Extra Work seats (list price / month each) (number). Buttons: Send request.
- Chips filter by use (One person, Several people, Shared), Unassigned, Waiting for seat and Offline.
- "Download installer": the company installer, or a per-person install link for multi-user devices.
- A device waiting for a seat captures nothing; a banner says how many and links to Request seats.
- **Empty:** "No devices yet. Download the program and install it on a device." **Error:** "Couldn't load devices." with a "Try again" button.

#### S14 · One device

Set-up, health, hardware, network and latest captures of one device.

- **Address:** `device-<device number>`. **Who:** Everyone except Employee. **Stories:** B2, B3, B9, B10, B11.
- **Top right:** Edit set-up.
- **Table "Windows accounts → people":** Windows account, Person, Mode, Now.
- **Table "Who used this device":** Person, How, device (only when it joined before), From, To, Duration, Active time, Last active. Under it: since when DayDesk knows it.
- **Table "This device joined before":** Device, Name, Joined, Ended, Last seen. Only when it did.
- **Table "Network connections":** Connection, Used by, Start, End, Duration, with a button to all of them on Network.
- **Table "Recent captures":** When, What.
- **Details shown:** Used by, Ownership, Monitored accounts, Location, Area, Credited to, Signed in now, Mode, Notice, Joined, Screenshots, Status, Last seen, Program, Clock, Offline store, Tamper events, Device name (its number, such as DEV-003), Device ID, Computer's UUID ("Not available" when it has none), Description, Device type (Computer), Desktop or laptop (what the program detects, such as Laptop, or "Unknown"; "set by an Admin" when one chose), Make, model, CPU, RAM, Disks, GPU, Displays, Operating system.
- **Pop-up "Set up a device":** Ownership (one of: Company-owned, Employee-owned): Who owns the device. The notice on it says so; Used by (one of: One person, Several people, Shared): One person: that person. Several people: one Windows account per person. Shared: credited to the device; Person (one-person devices) (pick from the list); Area (Shared and multi-user devices) (pick from the list): A one-person device takes its person's location and area; Monitored accounts (one of: All accounts, Selected accounts only); Windows accounts to monitor (Selected accounts only) (ticks): those that DayDesk has seen on the device; Add accounts by name (Selected accounts only) (text): Comma-separated. Buttons: Save.
- **Pop-up "Details of a device":** Device name (text, such as DEV-003 or LAB-01, at most 12 letters, digits and hyphens, with at least one letter): A link with the earlier name still leads here, until another device gets that name. The device ID never changes; Description (text, at most 120 characters): Where it stands or what it is for, in your own words; Desktop or laptop (one of: As detected, with what was detected, Desktop, Laptop; on an employee-owned device Not set, Desktop, Laptop). Buttons: Save. For whoever manages devices.
- **Pop-up "Match a Windows account":** Person (pick from the list). Buttons: Save.
- Edit set-up asks three things: Ownership (Company-owned, Employee-owned), Used by (One person, Several people, Shared) and Monitored accounts. An Employee-owned device offers only "Selected accounts only", and a shared device of the company only "All accounts". Fields that don't apply to the choice are hidden. Before saving, the pop-up says what is deleted (accounts without a tick, hardware details of a device that becomes the employee's own), what is recorded no more, and when a device's program is too old for private accounts, which then records nothing until it is updated. When no seat of the right kind is free, the pop-up says before saving that the device will wait and record nothing.
- Multi-user: each Windows account is matched to one person. An unmatched account shows "Not matched" and a Match button. The same person twice on one device is refused.
- Selected accounts only, on a company's device: the page names them, says that every other account is private, and lists the hardware as usual. Network connections and the other logs of the whole computer stay empty.
- Employee-owned: only the work Windows account is captured, only its Windows name and Windows version are listed under hardware, and a line says so.
- The device ID and the computer's UUID are shown on this page only. The search finds a device by its device ID, by its description, which it shows, and by a number that it had before.
- A device that comes back after a reset and a new install gets its number and its device ID back. The page of the time before goes on as DEV-004-OLD, says "DayDesk was installed on this device again", links to the new one, and leaves All Devices.
- Not sure whether it is the same device: "This may be DEV-004 again. Some of its serial numbers are the same, but not enough to be sure." with "Say if it is", for whoever manages devices.
- **Pop-up "Is DEV-010 the device that was DEV-004?":** Is it the same device? (one of: Yes, it was DEV-004; No, it is another device): Look at the device itself, and at who had DEV-004. If you aren't sure, choose No. Buttons: Save. Yes can't be undone.
- Offline: "Offline 3 days. Data will upload when it reconnects." Clock over 5 minutes off: "Clock is 12 minutes off. Times shown use server time."
- **Empty:** "Hardware details not received yet." **Error:** "Couldn't load this device." with a "Try again" button.

#### S15 · One location

Areas of one location, each with its devices, status and who is on them. Click a device to open it. An area page is the same screen with one area.

- **Address:** `loc-<location> and area-<area>`. **Who:** Everyone except Employee. **Stories:** D4.
- **Top right:** Working now.
- **Empty:** "No devices here yet." **When that situation happens:** "You don't have access to this location." **Error:** "Couldn't load this page." with a "Try again" button.

#### S80 · By location

One card for each location, with a line for all its areas and one for each area. The number is how many devices are there. The mark of an area is a solid dot when all its devices are on, a half dot when one is offline or waits for something, and a ring when it has none.

- **Address:** `mon-places`. **Who:** Everyone except Employee. **Stories:** D4.
- **Empty:** "No locations yet." **Error:** "Couldn't load this page." with a "Try again" button.

#### S16 · Uninstall requests

Every attempt to remove DayDesk from a device, with approver, tries and result.

- **Address:** `mon-uninstall`. **Who:** Super Admin, Admin. **Stories:** B7.
- **Table "Attempts":** Request, device, When, Approver User ID, Tries, Status.
- The approver presses Approve, enters the 6-digit code from their email, and the removal runs.
- **Empty:** "No uninstall attempts." **Error:** "Couldn't load this page." with a "Try again" button.

#### S17 · Print jobs

Every print job. "View pages" shows an image of each page when the printer driver allows it, else "Page image not available for this printer." The button needs the right to screen text, printed pages, scans and clipboard; without it only the log shows.

- **Address:** `mon-print`. **Who:** Everyone except Employee. **Stories:** C8.
- **Table "Print jobs":** When, Person / device, Document, Printer, Pages, Copies, Colour, App, Page images.
- **Empty:** "No print jobs in this period." **Error:** "Couldn't load print jobs." with a "Try again" button.

#### S18 · Scans, USB and clipboard

Three tabs. Scans and Clipboard show only with the right to screen text, printed pages, scans and clipboard. Clipboard is empty with the text "Clipboard logging is off" until the company switch is on, then lists time, person, device and copied text up to 1,000 characters. A copied picture is logged as "image copied".

- **Address:** `mon-peripherals`. **Who:** Everyone except Employee. **Stories:** C9.
- **Tabs:** USB, Scans, Clipboard.
- **Table "USB devices":** When, Person, device, Device, Event.
- **Tab "Scans", table:** When, Person, device, Scanner, App, Saved file.
- **Empty:** "Nothing logged in this period." **Error:** "Couldn't load this page." with a "Try again" button.

#### S19 · Network

Each Wi-Fi or cable connection, and each internet drop, per device.

- **Address:** `mon-network`. **Who:** Everyone except Employee. **Stories:** C10.
- **Top right:** the period (Today, 1 day, 7 days, 10 days, 30 days, All time, Custom). It opens on All time.
- **Figures:** Connected now, Internet drops today, Without internet today, Networks used today.
- **Filters:** All, Connected now, Wi-Fi, Cable, Internet drops.
- **Table "Connections":** Device with its Windows name, Type of device with make and model, Location with Area, Connection with the network's name, Used by, Start and End with their dates, Duration.
- A connection that is still on says "Connected now" and counts up to now. When the device went offline without reporting an end, the end is "Not known", with when the device was last seen.
- **Empty:** "Nothing here yet." **Error:** "Couldn't load this page." with a "Try again" button.

#### S20 · Location snapshots

Approximate place from the network, not GPS, at first activity and every 4 hours until midnight. Off by default; while off the page says so and links to Company Defaults.

- **Address:** `mon-location`. **Who:** Everyone except Employee. **Stories:** C11.
- **Table "Snapshots":** When, Person, device, Place.
- **Empty:** "Nothing here yet." **Error:** "Couldn't load this page." with a "Try again" button.

#### S21 · Failed Windows sign-ins

Wrong Windows passwords on one-person and multi-user devices. Shared devices are not tracked.

- **Address:** `mon-signins`. **Who:** Everyone except Employee. **Stories:** C12.
- **Table "Failed sign-ins":** When, device, Windows account, Attempts.
- **Empty:** "Nothing here yet." **Error:** "Couldn't load this page." with a "Try again" button.

### Work

#### S22 · Work dashboard

First page of Work. Counts cover only projects the person can see.

- **Address:** `work-home`. **Who:** Everyone. **Stories:** F14.
- **Top right:** New project.
- **Figures:** Total projects, Overdue projects, Due this week, Completion rate.
- **Table "Projects":** ID, Project, Owner, Status, Progress, Due.
- **Pop-up "New project":** Name (text); Code (text): Task IDs use it: P010-TSK-001; Parent project (optional) (pick from the list); Client (pick from the list); Team (pick from the list); Start date (text); Start of first task (day offset) (number). Buttons: Create.
- Click a project, an upcoming task or an overdue task to open it.
- **Empty:** "No projects yet. Create one." **Error:** "Couldn't load the dashboard." with a "Try again" button.

#### S23 · My Work

The person's own tasks, projects and task time today.

- **Address:** `work-my`. **Who:** Everyone. **Stories:** F3, G1, G9.
- **Top right:** New task.
- **Tabs:** Open, Watching, Favourites, Done.
- **Pop-up "New task":** Title (text); Project (pick from the list); Type (one of: Task, Subtask, Milestone, then the company's own types); Assignee (pick from the list); Priority (one of: Low, Normal, High, Urgent); Due in (days) (number); Estimate (hours) (number). Buttons: Create task.
- Start on a task starts its timer and shows the running-task bar on every Work page: task, time, Pause, Stop. Starting another task stops the first.
- During the person's own Private time their timer waits and goes on by itself afterwards. Start, Resume, confirming untagged time and typing time on a timesheet are refused: "Private time is on, so no time can be logged. End it on your device first." Stop, and making or changing a task still work.
- Pause stops only the task timer.
- After a safety stop: "Your timer on P004-TSK-019 stopped automatically after 10 hours."
- **Empty:** "No tasks assigned to you yet." **When that situation happens:** "Couldn't start the timer. Check your connection." **Error:** "Couldn't load this page." with a "Try again" button.

#### S24 · Projects

All projects with client, owner, team, boards, tasks, billable, status and due date. Sub-projects sit under their parent with an arrow.

- **Address:** `work-projects`. **Who:** Everyone. **Stories:** F1, F13.
- **Top right:** From template, New project.
- **Table "All":** ID, Name, Client, Owner, Team, Boards, Tasks, Billable, Status, Due.
- Deleting a project that has logged time is refused with Archive offered instead.
- **Empty:** "No projects yet. Create one." **Error:** "Couldn't load projects." with a "Try again" button.

#### S25 · One project

Boards as tabs, tasks as List, Board, Table or Gantt, with budget, expected apps, idle-timer choice and sub-projects beside them.

- **Address:** `project-<code>`. **Who:** Everyone. **Stories:** F1, F5, G2, G8, H3.
- **Top right:** Save as template, Archive, Add task.
- **Tabs:** one tab per board.
- **Filters:** List, Board, Table, Gantt; All, Assigned to me, Due this week, Overdue.
- **Pop-up "Save as template":** Template name (text). Buttons: Save.
- **Pop-up "Expected apps and websites":** One per line (long text): Tasks add to this list. Apps used during a timer that are not here may be flagged. Buttons: Save.
- Board view: drag a card to another column to change its status. On a phone, use the status menu on the card.
- "Expected apps and websites" and the idle-timer panel are hidden from Background-mode and Work-only employees; expected apps also need the task-check right.
- **Empty:** "This project has no tasks yet." **Error:** "Couldn't load this project." with a "Try again" button.

#### S26 · All tasks

Every task the person can see, in four views, with quick filters and saved views.

- **Address:** `work-tasks`. **Who:** Everyone. **Stories:** F4, F5.
- **Top right:** New task.
- **Filters:** List, Board, Table, Gantt; All, Assigned to me, Due this week, Overdue.
- **Pop-up "Save this view":** Name (text). Buttons: Save.
- **Empty:** "No tasks yet." **Error:** "Couldn't load tasks." with a "Try again" button.

#### S27 · One task

Details, Comments, Time and History as tabs; fields and settings beside them.

- **Address:** `task-<task ID>`. **Who:** Everyone. **Stories:** F2, F8, F15, G1, G2, G8, G9.
- **Top right:** Start, Complete.
- **Tabs:** Details, Comments, Time, History.
- **Tab "Time", table:** Who, Start, End, Time, Note.
- **Details shown:** Task ID, Status, Priority, Assignee, Due, Type, Labels, Watchers, Billable, Recurring, Blocked by, then the company's own fields.
- **Pop-up "Set parent":** Parent task (pick from the list). Buttons: Save.
- **Pop-up "Add dependency (blocked by)":** Blocked by (pick from the list). Buttons: Save.
- **Pop-up "Add expected app or website":** App or website (text). Buttons: Save.
- Start or Pause and Complete stay at the top right.
- Comments accept @mention; the mentioned person is told.
- Attachments up to 25 MB, else "File too large. Maximum 25 MB."
- A dependency that loops is refused: "This would make the task depend on itself."
- Time tab: task-vs-activity flags appear only for roles with that right, never for the employee.
- The idle-timer panel is hidden from Background-mode and Work-only employees.
- **Empty:** "This task has no activity yet." **Error:** "Couldn't load this task." with a "Try again" button.

#### S28 · Recurring and checklists

Tasks that repeat, with the next copy's date and when they end.

- **Address:** `work-recurring`. **Who:** Everyone. **Stories:** F7.
- **Top right:** Make a task recurring.
- **Table "Recurring":** Task, Title, Repeats, Next copy, Ends.
- **Pop-up "Make a task recurring":** Task (pick from the list); Repeats (one of: Daily, Weekly, Monthly, on day 1, Yearly, Every 7 days after completion); Ends (text). Buttons: Save.
- **Empty:** "Nothing here yet." **Error:** "Couldn't load this page." with a "Try again" button.

#### S29 · Timesheets

One week per person, Monday to Sunday.

- **Address:** `work-timesheets`. **Who:** Everyone. **Stories:** F11.
- **Top right:** Download.
- **Tabs:** My timesheet (employees), To approve (approvers).
- **Table "To approve":** Person, one column per day, Total, Status, Approver.
- Employee: "My timesheet" tab with Confirm and submit. Approver: "To approve" tab with Approve, Reject and Approve all submitted.
- Interactive-mode employees see Day, From activity, Task time, Confirmed. Background-mode and Work-only employees see Day, Task time, Added by hand, Confirmed (section 6).
- Not enough days: "Couldn't submit. 2 days have no entries."
- **Empty:** "No timesheets for this week." **When that situation happens:** "Couldn't submit. 2 days have no entries." **Error:** "Couldn't load this page." with a "Try again" button.

#### S30 · Daily report

Three boxes to fill at the end of the day; managers see their team's reports. The link is hidden when the company switches both reports off.

- **Address:** `work-eod`. **Who:** Everyone. **Stories:** F12.
- **Panel "My end-of-day report":** What I finished today (long text); Blocked or need help (long text); Plan for tomorrow (long text).
- **Empty:** "Nothing here yet." **Error:** "Couldn't load this page." with a "Try again" button.

#### S31 · Untagged time

Worked time with no timer, with the task it most likely belongs to. "Confirm" is one click; "Pick another" opens a task list. Hidden from Background-mode and Work-only employees.

- **Address:** `work-untagged`. **Who:** Super Admin, Admin, Manager, Branch Manager, Employee (Interactive), View Only. **Stories:** G6.
- **Pop-up "Pick a task":** Task (pick from the list). Buttons: Save.
- **Empty:** "No untagged time. Every worked minute has a task." **Error:** "Couldn't load this page." with a "Try again" button.

#### S32 · Task vs activity

Apps used during a task timer that were not expected. Managers and above only.

- **Address:** `work-check`. **Who:** Everyone except Employee. **Stories:** G3, G4, G7.
- **Top right:** Download.
- **Figures:** Open flags, Short limit (no allowed list), Long limit (not expected), Check off for.
- **Filters:** Open, Accepted, Fine, All.
- **Table "Flags for the chosen day":** Person, Task, Timer period, App or website, Minutes, Why flagged.
- "Accept once" clears one flag. "Add to expected list" also stops it next time. "Edit time with reason" changes the timer period and is logged.
- "allowed but not expected" uses the long limit (10 minutes); "on no allowed list" uses the short limit (2 minutes).
- **Empty:** "No flags. Everything matched the expected lists." **When that situation happens:** "Check not available: no device assigned." **Error:** "Couldn't load this page." with a "Try again" button.

#### S33 · Estimated vs actual

Estimate, actual and status per task: Within, Over by percent, No estimate.

- **Address:** `work-estimates`. **Who:** Everyone. **Stories:** G5.
- **Table "Tasks with time":** Task, Title, Assignee, Estimate, Actual, Status.
- **Empty:** "Nothing here yet." **Error:** "Couldn't load this page." with a "Try again" button.

#### S34 · Clients

Client records with currency, terms, tax ID and contact. A client with projects can be archived, not deleted.

- **Address:** `work-clients`. **Who:** Super Admin, Admin, View Only. **Stories:** H1.
- **Top right:** Add a client.
- **Table "Clients":** ID, Name, Country, Currency, Terms, Tax ID, Contact, Projects.
- **Pop-up "Add a client":** Name (text); Country (text); Currency (one of: INR, USD, EUR, AED); Tax ID (text); Payment terms (one of: Advance, 15 days, 30 days, 45 days, 60 days); Contact phone (text). Buttons: Save.
- **Empty:** "No clients yet." **When that situation happens:** "This client has projects. Archive it instead." **Error:** "Couldn't load this page." with a "Try again" button.

#### S35 · Budgets

Hours and money used against each project's budget, with a chart of hours by week. Alert at 100%.

- **Address:** `work-budgets`. **Who:** Everyone except Employee. **Stories:** H3.
- **Table "Burn-down":** Project, Hours used, Budget, Money budget, Status.
- **Empty:** "No budgets set." **Error:** "Couldn't load this page." with a "Try again" button.

#### S36 · Org chart and archive

Reporting lines from User Master, and archived projects and tasks with Restore.

- **Address:** `work-org`. **Who:** Everyone. **Stories:** F13.
- **Table "Archive":** Item, Archived.
- **Empty:** "Nothing here yet." **Error:** "Couldn't load this page." with a "Try again" button.

### Reports (same pages from both modules)

#### S37 · Standard reports

A card per report, 18 in all: Attendance; Worked and idle time; Productivity; Apps and websites; Typing and mouse; Alerts; Task time; Task vs activity; Timesheets; Estimated vs actual; Budget burn; Targets; Task-completion targets; Print jobs; USB and scans; Live view log; Private time; device health and inventory.

- **Address:** `rep-list`. **Who:** Everyone except Employee. **Stories:** I1.
- A report about something the role can't see is not listed.
- **Empty:** "No reports available for your role." **Error:** "Couldn't load this page." with a "Try again" button.

#### S38 · One report

Filters on top (person, team, location, area, project, task, dates), the table below, Excel and PDF at the top right. All 18 reports use this one screen.

- **Address:** `report-<name>`. **Who:** Everyone except Employee. **Stories:** I1.
- **Top right:** Schedule, PDF, Excel.
- **Table "Attendance":** Person, Location, Days worked, Worked, Productive.
- Over 100,000 rows: "This report is large. We'll email it to you."
- A missing day shows "No data: device offline", never zero.
- **Empty:** "No rows for these filters." **When that situation happens:** "This report is large. We'll email it to you." **Error:** "Couldn't load this page." with a "Try again" button.

#### S39 · Scheduled emails

Reports sent by themselves. "Send to" is the email box in section 9.2. A user who leaves is removed automatically.

- **Address:** `rep-schedules`. **Who:** Everyone except Employee. **Stories:** I2.
- **Top right:** Schedule a report.
- **Table "Schedules":** Report, When, To, Format.
- **Pop-up "Schedule a report":** Report (any standard report); How often (one of: Daily 08:00, Weekly, Mondays 08:30, Monthly, day 1); Send to (email box, section 9.2); Format (one of: Excel, PDF). Buttons: Save.
- **Empty:** "No scheduled reports." **Error:** "Couldn't load this page." with a "Try again" button.

#### S40 · Weekly scorecard

One row per person per week for managers.

- **Address:** `rep-scorecard`. **Who:** Everyone except Employee. **Stories:** I3.
- **Top right:** PDF.
- **Table "Scorecard":** Person, Days, Worked, Productive, Late, Tasks done, On time, Flags.
- **Empty:** "Nothing here yet." **Error:** "Couldn't load this page." with a "Try again" button.

### Me and set-up (same pages from both modules)

#### S41 · My Day

Interactive-mode people only: today and the last 7 days. Never screenshots, app lists, websites, typing speed or anything about live view.

- **Address:** `me-day`. **Who:** Admin, Manager, Branch Manager, Employee (Interactive). **Stories:** D8.
- **Figures:** First start, Last activity, Worked, Idle, Break, Productive hours.
- **Table "Last 7 days":** Day, First start, Last, Worked, Idle, Break, Productive.
- **Empty:** "No activity today yet." **Error:** "Couldn't load this page." with a "Try again" button.

#### S42 · My alerts and disputes

Interactive-mode people only: their own alerts, each with Dispute (a comment is required).

- **Address:** `me-alerts`. **Who:** Admin, Manager, Branch Manager, Employee (Interactive). **Stories:** E6.
- **Pop-up "Dispute this alert":** Why is this alert wrong? (long text). Buttons: Send dispute.
- **Empty:** "No alerts for you." **When that situation happens:** "Couldn't send your dispute. Try again." **Error:** "Couldn't load this page." with a "Try again" button.

#### S43 · My profile

Own details and sign-in choices. User ID never changes; username can.

- **Address:** `me-profile`. **Who:** Everyone. **Stories:** J2, F15.
- **Details shown:** User ID, Organisation ID, Role, Reports to, Mobile, Home, Email.
- **Panel "Account":** Username (text): Must be unique across DayDesk.
- **Panel "Sign-in":** Two-factor (switch): Optional for your role; Backup codes (Show codes): Use one if you lose your phone; Email notifications for tasks (switch): Assigned, @mention, due soon; Browser notifications (switch): Task alerts in the browser if you allow them.
- **Empty:** "Nothing here yet." **Error:** "Couldn't load this page." with a "Try again" button.

#### S81 · Support

A form that writes to DayDesk's help desk. It leaves as an email to the support address of the console's Product settings (support@daydesk.in), where it becomes a ticket. DayDesk keeps nothing of it and shows no status.

- **Address:** `me-support`. **Who:** Everyone. **Stories:** —. The owner asked for it on 25 Dec 2026.
- **Line on top:** "The answer comes to your email inbox, meera@…, not inside DayDesk." After sending, until the person leaves the page: "Sent to DayDesk support." before it. Short message: "Sent. The answer comes to your email inbox".
- **Panel "Write to DayDesk support":** Organisation ID (can't be changed): Filled in for you. It can't be changed; Answer goes to (the person's email address, can't be changed): Your email address in DayDesk. If it's wrong, ask your company's Super Admin to change it (a Super Admin sees only the first sentence); Subject (text, 3 to 120 letters); Content (long text, 10 to 5,000 letters): What you did, what you expected and what happened. Leave out passwords and codes. Under it: "DayDesk adds your name, User ID, role, company, browser and system (such as Windows), and nothing else." Button: Send.
- **The email** always has the same layout. Subject: "[DayDesk]" and the person's subject. Text: SUPPORT REQUEST; "Send the answer to meera@…, never to a no-reply address."; Product, Organisation ID, Company, Name, User ID, Role, Email, Browser (and system); Subject; Content. What DayDesk knows comes from the sign-in, never from the form, and nothing about the person's work or their company's devices is added. An answer to it goes to the person.
- **When it can't be sent,** the boxes keep what was typed, and the page says why: "Couldn't send it. Your words are still here. Try again."; "You've tried 10 times in a day, and that is the most. Your words are still here: send them tomorrow."; "DayDesk can't send more requests today. Your words are still here." (80% of the day's emails are used, and the rest is kept for codes); "This account has a made-up email address, so an answer couldn't reach you." After each: "You can also write to support@daydesk.in yourself.", unless DayDesk couldn't look the address up. When the session has ended: "You're signed out. Copy your words, then sign in again." with a link.
- **Error:** "Couldn't load this page." with a "Try again" button.

#### S44 · Search results

Opened with Enter in the top bar or Ctrl K. Shows only what the person may see. Employees get tasks only.

- **Address:** `search`. **Who:** Everyone. **Stories:** —.

#### S45 · Set-up checklist

Six steps for a new company: add locations, add areas, create teams, add users, set up the productivity profile, install the program. Each ticks itself when done. It also stays on the home page until finished.

- **Address:** `set-checklist`. **Who:** Super Admin, Admin. **Stories:** A2.
- **Empty:** "Nothing here yet." **Error:** "Couldn't load this page." with a "Try again" button.

#### S46 · Import from spreadsheet

Users, devices, tasks and app lists. Download a template, upload it, check the row-by-row preview, confirm.

- **Address:** `set-import`. **Who:** Super Admin, Admin. **Stories:** A4.
- Bad rows: "12 rows have problems. Fix them and upload again, or import only the 88 good rows."
- **Empty:** "Nothing here yet." **Error:** "Couldn't load this page." with a "Try again" button.

### Settings: home

#### S47 · Settings

The gear in the top bar. A search box and one card per group, listing only pages this role can open. While in Settings the left menu lists these groups with all their pages.

- **Address:** `set-home`. **Who:** Everyone except Employee. **Stories:** —.

### Settings: every page

#### S48 · Organisation Profile

Company details, the two site addresses, and the two whole-company actions: Export all data and Hand over Super Admin (Super Admin only).

- **Address:** `set-org`. **Who:** Super Admin, Admin. **Stories:** A10.
- **Top right:** Edit.
- **Details shown:** Legal name, Short name, Organisation ID, GSTIN, Registered address, Phone, Default time zone, Customer since, Monitor, Work.
- **Pop-up "Edit Organisation Profile":** Legal name (text); Short name (text): Shown in the top bar; GSTIN (text). Buttons: Save.
- **Empty:** "Nothing here yet." **Error:** "Couldn't load this page." with a "Try again" button.

#### S49 · Export all data

Starts a background job; the email link lasts 24 hours. Very large exports split into numbered parts.

- **Address:** `set-export`. **Who:** Super Admin. **Stories:** A10.
- **Empty:** "Nothing here yet." **When that situation happens:** "The export failed. We've been told and will retry within an hour." **Error:** "Couldn't load this page." with a "Try again" button.

#### S50 · Hand over Super Admin

Both people confirm with an emailed code. The old Super Admin picks their next role first (section 15).

- **Address:** `set-handover`. **Who:** Super Admin. **Stories:** A9.
- **Panel "Hand over":** New Super Admin (pick from the list).
- **Empty:** "Nothing here yet." **Error:** "Couldn't load this page." with a "Try again" button.

#### S51 · Subscription

Plan, seats, monthly total, seat requests and what happens if an invoice is unpaid. No card payment in the product.

- **Address:** `set-subscription`. **Who:** Super Admin. **Stories:** A6, J7.
- **Top right:** Request seats.
- **Figures:** Plan, monitored device seats, shared device seats, Work seats, Monthly total. With a Work plan the two kinds of device seats are one figure, "Not in your plan".
- **Table "Seat requests":** Request, When, By, monitored devices, shared devices, Work seats, Status.
- **Empty:** "Nothing here yet." **Error:** "Couldn't load this page." with a "Try again" button.

#### S52 · Location Master

One panel per location with its areas. Deleting a location in use: "This location still has 4 devices and 12 people. Move them first."

- **Address:** `set-locations`. **Who:** Everyone except Employee. **Stories:** A3.
- **Top right:** Add location.
- **Table "One table per location":** Area, devices, People.
- **Pop-up "Add location":** Name (text); City (text); Address (text); Phone (text); Time zone (one of: any world time zone, Asia/Kolkata first). Buttons: Save.
- **Pop-up "Add area":** Name (text). Buttons: Save.
- **Pop-up "Edit location":** Name (text); Time zone (one of: any world time zone, Asia/Kolkata first). Buttons: Save.
- **Pop-up "Rename":** Name (text). Buttons: Save.
- **Empty:** "No locations yet. Add your first branch." **Error:** "Couldn't load this page." with a "Try again" button.

#### S53 · User Master

Every person, active or deactivated.

- **Address:** `set-users`. **Who:** Everyone except Employee. **Stories:** A3, A9, B4, D22, G7.
- **Top right:** Import, Add a user.
- **Filters:** Active, Deactivated.
- **Table "People":** Person, User ID, Username, Employee ID, Role, Home, Teams, Mode, Work login, Check.
- **Pop-up "Add a user":** Full name (text); Username (product-wide) (text); Email (text); Mobile number (text); Employee ID (optional) (text); Designation (text); Role (one of: every role in Role Master); Reporting manager (pick from the list); Home area (pick from the list). Buttons: Save.
- Add a user: the fields below, plus the two password switches in section 15.
- Edit a user adds: preferred name (shown in the top bar as "name · employee ID"), teams, monitoring mode (From role, Interactive, Background), Monitored, Has a Work login, Task-vs-activity check, Private time allowed, Productivity profile (none of their own, or one of the profiles of S59, which then goes before every other; only for who may change those), and the viewing scope picker (section 9.1).
- Deactivate explains what happens: seat frees, sign-in stops, data stays, one-person device becomes Unassigned, running timer stops. The only Super Admin can't be deactivated: "You can't deactivate the only Super Admin. Hand over first."
- Errors sit under the field: "This username is already used in DayDesk.", "This email is already used. Use another email."
- **Empty:** "No users yet." **Error:** "Couldn't load this page." with a "Try again" button.

#### S54 · Role Master

One table of rights by role, then settings for the chosen role: default mode, two-factor and approver.

- **Address:** `set-roles`. **Who:** Super Admin, Admin. **Stories:** B4, J2, E8.
- **Top right:** New role (copy of…).
- **Filters:** one button per role.
- **Table "Rights":** Right, then one column per role.
- **Panel "settings":** Default monitoring mode (Interactive or Background): People get this unless it is changed for them. Never per team; Two-factor sign-in (switch): On by default for Super Admin and roles with sensitive rights; Approver for this role (one of: Reporting manager, Any Super Admin, Any Admin, Any Manager, a named person): Timesheets, disputes, seat-free requests. If the approver is away, anyone in that approver role can act; AI connector (MCP) (switch): Each user can connect their own AI assistant; audited.
- **Pop-up "New role":** Name (text); Copy rights from (one of: Admin, Manager, Branch Manager, Employee, View Only). Buttons: Save.
- New role copies an existing one. The Super Admin role can't be edited, renamed or deleted.
- Sensitive rights (★) sit in their own block at the bottom.
- **Empty:** "Nothing here yet." **Error:** "Couldn't load this page." with a "Try again" button.

#### S55 · Template Master

Every message DayDesk sends, the channels, task and project templates, and the delivery log. Details in section 10.

- **Address:** `set-templates`. **Who:** Super Admin, Admin. **Stories:** F6, E5.
- **Tabs:** Messages, Channels, Task and project templates, Delivery log.
- **Filters:** All, From rules, Monitoring, Work, People, Security.
- **Table "Events":** Event, Type, Channels on, Wording.
- **Tab "Task and project templates", table:** ID, Name, Boards, Tasks, Default roles, From.
- **Tab "Delivery log", table:** When, Event, Channel, To, Result.
- **Empty:** "Nothing here yet." **Error:** "Couldn't load this page." with a "Try again" button.

#### S56 · One message template

One panel per channel: on/off, wording, preview. Details in section 10.

- **Address:** `tpl-<event>`. **Who:** Super Admin, Admin. **Stories:** E5.

#### S57 · Terminology Master

The customer's own word for Location, Area, Team, Project and Task. Saved words show on every screen, singular and plural. Empty box = product word.

- **Address:** `set-terms`. **Who:** Super Admin, Admin. **Stories:** A5.
- **Empty:** "Nothing here yet." **When that situation happens:** "Couldn't save. The word can be 1 to 30 letters." **Error:** "Couldn't load this page." with a "Try again" button.

#### S58 · Teams

Manager, members, locations and shifts of each team. Never used for mode or capture settings.

- **Address:** `set-teams`. **Who:** Everyone except Employee. **Stories:** A3, D13.
- **Top right:** New team.
- **Table "Teams":** Team, Manager, Members, Locations, Shifts, About.
- **Pop-up "New team":** Name (text); Manager (pick from the list). Buttons: Save.
- **Empty:** "Nothing here yet." **Error:** "Couldn't load this page." with a "Try again" button.

#### S59 · Productivity Profiles

Every area with shared computers, every team and every profile, with what is still to answer there. Since 27 December 2026 it begins with the places and not with lists: someone sees which counter has no answers yet and presses "Set up".

**Which profile decides**, app by app, is the closest one that says something: the person's own, then the device's, the team's, the area's, the location's, one for the whole company, and last "Whole company", the company's own answers, which are for everyone. Of two equally close ones a name goes before "everything else", and then the more allowing one wins. Inside one profile the exact name goes first, then a name that means the same app (WhatsApp and WhatsApp.Root), for a website the closest address and then the kind of website, then the longest part of a name, and last "everything else". On a shared device nobody is signed in, so its own profile, its area's or its location's decides, never a team's. What nobody has decided counts as neutral.

- **Address:** `mon-profiles`. **Who:** Everyone except Employee. Admins and Super Admins change it. **Stories:** D11.
- **Top right:** One sheet for all areas (S83), Set up a profile (S82). Only for who may change profiles.
- **What people asked for** (only when there is something): a line for each app or website that someone at a device asked for from the window of a rule (section 12), with the note, the device and how often. "Allow" asks on which profile, the closest one first, and as what: Productive or Neutral. It counts from today on and the device opens it within a minute. For a rule about a list of things to keep away from, allowing takes the name off that list. "Decline" keeps it blocked under a rule that blocks, also when nobody had used it before. When a closer profile or a wider entry would still hold it back, "Allow" saves nothing and says which of the two it is. With its rule, a waiting request goes too. What was answered in the last 7 days folds away below. Someone who may not change profiles sees the lines without the buttons.
- **List "Areas and teams":** areas with shared computers that have no profile stand first, then such teams, both with "Not set up" and "Set up". Then every profile by whom it is for, with a bar of the last 30 days (productive, neutral, unproductive, without an answer) and "Answer 4 new" or "Open". "Whole company" stands last.
- **Panel "Check one app":** Where (an area, a team, a person or a device, or the whole company), App or website, Check. One sentence says what it counts as there and which profile says so. Only for who may change profiles.
- **Empty:** "Whole company" alone, with "Nothing was used there in the last 30 days". **Error:** "Couldn't load this page." with a "Try again" button.

#### S82 · One productivity profile

Three steps, and beside them how the last 30 days would look with these answers. Nothing changes before it is saved. "Whole company" has no name and is for everyone, so it has the last two steps only.

- **Address:** `profile-<ID>`, `profile-new`, `profile-company` for the whole company. **Who:** Everyone except Employee reads; Admins and Super Admins change. **Stories:** D11.
- **Step 1 "Whose computers":** a card to tick for each area with shared computers and each team, with the profile it has now. "Only one" finds a person, a device, a location or any other area by its name. What is ticked goes off the profile that had it, so that each has one.
- **Step 2 "What is work there":** everything that was used there in the last 30 days, the longest first, with what it is and how long. Each has three answers: Productive, Neutral, Unproductive. "Needs your answer" shows only what nobody has decided about. Below it whole kinds of website at once, and a box for a name that nobody has used yet. DayDesk works out whether it is an app or a website.
- **What DayDesk suggests:** answers about apps and websites it knows, never about those that are work for some and not for others, such as WhatsApp. In a new profile they are filled in already. In a profile that has answers they only stand beside the name, with "Take all 5 suggestions": nothing that is saved changes by itself, and no suggestion goes against the whole company's answer.
- **"More choices"** (closed at first): an app or website that nobody has decided about (follows the whole company, or a group); leave someone out; past reports (stay as they are, or work out this month, last month or all of them again).
- **Step 3 "Read and save":** the whole profile in a few sentences. When something unproductive is opened there: only count it (the usual choice), tell me, show a message on the screen, or block it, as a trial first. That makes a rule (S71). A profile that has rules lists them instead. The name, which is filled in already.
- **Pop-up "Remove …?":** its people and computers follow the other profiles and the whole company again. Past reports. Buttons: Remove.
- **When that situation happens:** "An earlier change is still being worked into the reports. That takes a few minutes. Save again after that."
- **Error:** "Couldn't load this page." with a "Try again" button.

#### S83 · The productivity sheet

The same answers in Excel, for one area, team or profile, or for all of them side by side.

- **Address:** `profile-sheet`, with `?for=` for one of them. **Who:** Admins and Super Admins. **Stories:** D11.
- **Top right:** Download the sheet, Upload it.
- **On the page:** Sheet for (which one), a picture of the sheet, and how it works in four lines.
- **The sheet:** one row for each app and website that was used and each kind of website, with what it is and how long it was used in 30 days. Only the yellow part is to fill in: "Is it work here?", or one column for each area and team. Each yellow cell has a list to pick from, and the answers that count, or that DayDesk suggests where there are none, are in it already. A new name goes in the first empty row. At most 40 columns.
- **Pop-up "What DayDesk read":** how many answers for whom, and a choice for each cell that isn't clear. Past reports. Nothing is saved before "Save 12 answers". An empty cell changes nothing.
- A sheet from before 27 December 2026, with a column for the profile and one for the group, is still read. It says what was saved, and for each row that couldn't be read why.
- **Error:** "Couldn't load this page." with a "Try again" button.

#### S60 · Task and project templates

Third tab of Template Master, and also opened by "From template" on Projects, which is how Managers reach it. "Use" creates a project from a copy; later edits don't change existing projects. Employees and View Only can look but not use or edit.

- **Address:** `work-templates`. **Who:** Everyone. **Stories:** F6.
- **Top right:** New template.
- **Table "Your templates and the starter library":** ID, Name, Boards, Tasks, Default roles, From.
- **Empty:** "No templates yet." **Error:** "Couldn't load this page." with a "Try again" button.

#### S61 · Fields, Task Types and Skills

Three lists. Task, Subtask and Milestone can't be deleted; the customer adds its own types beside them.

- **Address:** `work-fields`. **Who:** Everyone except Employee. **Stories:** F8.
- **Table "Custom fields":** Field, Type, Used on.
- **Empty:** "Nothing here yet." **Error:** "Couldn't load this page." with a "Try again" button.

#### S62 · Rates and Currencies

Rates with start dates, and exchange rates typed by hand with history. Most specific rate wins: person, role, project, client.

- **Address:** `work-rates`. **Who:** Super Admin, Admin, View Only. **Stories:** H2.
- **Top right:** Add a rate.
- **Table "Rates":** Level, Applies to, Rate, From.
- **Table "Currencies (manual rates, history kept)":** Currency, ₹ per unit, Set on.
- **Empty:** "Nothing here yet." **Error:** "Couldn't load this page." with a "Try again" button.

#### S63 · Company Defaults

Company-wide numbers and switches. Each saves at once and shows "Saved". Starting values are in section 16.

- **Address:** `set-company`. **Who:** Super Admin, Admin. **Stories:** D15, G8, C9, C11, C14.
- **Panel "Activity and idle":** Idle after (min): Minutes without keyboard or mouse input; Discard idle time (switch): Changes reports from that day forward only; Time-clock rounding (one of: Off, 5 min, 10 min, 15 min): Round first and last activity times; Manager sees (Whole chain or Direct reportees): Reporting chain for team access; Private time daily limit (min): Interactive mode only; going over alerts the manager.
- **Panel "Task timers":** Pause task timers when the device is idle (switch): Company default; projects and tasks can override (e.g. "Don't pause" for phone calls). Same in both modes; Safety stop (hours): Any timer running longer stops and is flagged "Stopped automatically"; Daily self-report (switch): Employees fill a short report; End-of-day report (switch).
- **Panel "Task-vs-activity check":** Check on for the company (switch): Off automatically for Work-only people and people without a one-person or multi-user device; Long limit · allowed but not expected (min): Can change per team, person or task; Short limit · on no allowed list (min): Can change per team, person or task.
- **Panel "Capture switches":** Clipboard logging (switch): Off by default; own retention period; Location snapshots (switch): Off by default; Live view sound (switch): Live view only, starts muted.
- **Empty:** "Nothing here yet." **Error:** "Couldn't load this page." with a "Try again" button.

#### S64 · Security and Sign-in

Two-factor by role, wrong-password email, backup codes, and automatic sign-out (section 15).

- **Address:** `set-security`. **Who:** Super Admin, Admin. **Stories:** J2, J3.
- **Table "Two-factor by role":** Role, Two-factor, Why.
- **Panel "Passwords":** Email the account owner after 3 wrong passwords (switch): Standard lock-out also applies: 15 minutes after too many tries; Backup codes (ON): For a lost phone; each person keeps their own; Sign-in limited to office internet addresses (Later): Version 2.
- **Empty:** "Nothing here yet." **Error:** "Couldn't load this page." with a "Try again" button.

#### S65 · Data Retention

How long each data type is kept. Shortening warns "This will delete 14 months of screenshots tonight. Type DELETE to confirm."

- **Address:** `set-retention`. **Who:** Super Admin, Admin. **Stories:** J5.
- **Table "Data types":** Data type, Keep for, Allowed.
- **Empty:** "Nothing here yet." **Error:** "Couldn't load this page." with a "Try again" button.

#### S66 · Notifications

Who gets each alert, and whether by instant email, daily digest or only in the app. Wording lives in Template Master.

- **Address:** `set-notifications`. **Who:** Super Admin, Admin. **Stories:** E5.
- **Table "Alert delivery":** Alert, Recipients, Email, In-app.
- **Panel "Other notifications":** Task assigned, @mention, due soon, timesheet to approve (switch): Email can be switched off per person; browser notifications if allowed; Manager daily summary (AVAILABLE): Managers who switch it on; Seats waiting, seat request approved (ON): Super Admin; Non-payment reminders and lock (ON): Super Admin; banner in the app; Data export ready (ON): Super Admin.
- **Empty:** "Nothing here yet." **Error:** "Couldn't load this page." with a "Try again" button.

#### S67 · AI Connector (MCP)

Which roles may connect their own AI assistant, and the address to use.

- **Address:** `set-mcp`. **Who:** Super Admin, Admin. **Stories:** J8.
- **Details shown:** Server, Sign-in, Connected now.
- **For the Super Admin:** everyone's use in the last 30 days, everyone's connected assistants, all AI activity.
- **The person's own page, AI Assistant (`me-ai`, menu group Me):** for whoever's role has it. From top to bottom: the switch, the link and four questions to begin with; the use of the last 30 days; the connected assistants; 12 AI apps with the steps for each; questions to copy; a chart of the use; what an assistant can look up, change and never do; when a connection ends; the AI activity. It suggests only questions that this person's role, modules and logins can answer.
- **Empty:** "Nothing here yet." **Error:** "Couldn't load this page." with a "Try again" button.

#### S68 · Support Access

One switch, on for 24 hours, that lets DayDesk support open screenshots and recordings. Live view is never available to support.

- **Address:** `set-support`. **Who:** Super Admin. **Stories:** A11.
- **Panel "24-hour support access":** Let DayDesk support open screenshots and recordings (switch): Off. Switch on for 24 hours when support asks; Live view (NEVER): Never available to DayDesk support.
- **Empty:** "Nothing here yet." **Error:** "Couldn't load this page." with a "Try again" button.

#### S69 · Capture Settings

Screenshot frequency, blur and off, in the order person or device, role, location, company default. Never by team.

- **Address:** `mon-capture`. **Who:** Super Admin, Admin, Manager, Branch Manager. **Stories:** C4, C5.
- **Top right:** Add an override.
- **Table "Settings in order of priority":** Level, Who or what, Screenshots, Blur.
- **Panel "Other capture switches (company)":** Clipboard logging (switch): Time, person, device and copied text up to 1,000 characters. Off by default; Location snapshots (switch): From the network, first activity to midnight, every 4 hours. Off by default; sound of the computer in live view (switch): Live view only, starts muted. Never in recordings, never the microphone.
- **Pop-up "Add an override":** Level (one of: Person or device, Role, Location); Who or what (pick from the list); Screenshot frequency (1, 2, 5, 10, 15, 20, 30 or 45 minutes, up to 4 hours (15 choices)): From 1 minute to 4 hours. Each screen is captured separately. Buttons: Save.
- **Empty:** "Nothing here yet." **Error:** "Couldn't load this page." with a "Try again" button.

#### S70 · Rules

All rules with a plain sentence each. The switch turns a rule on or off within 1 minute. Click a row to edit. Details in section 8.

- **Address:** `mon-rules`. **Who:** Everyone except Employee. **Stories:** E1, E3.
- **Top right:** New rule.
- **Figures:** Active rules, Fired yesterday, Off or expired, devices waiting for an update.
- **Filters:** All, Active, Off, Expired.
- **Table "Rules":** On, Rule, Type, Applies to, Valid, Last fired.
- **Empty:** "No rules yet. Rules warn, block, capture or notify when something happens on a device." **Error:** "Couldn't load this page." with a "Try again" button.

#### S71 · Rule editor

Five numbered blocks and a live summary. Details in section 8.

- **Address:** `rule-<ID> and rule-new`. **Who:** Everyone except Employee. **Stories:** E1, E3.

#### S72 · Alert Rules

Thirteen built-in alerts, each with on/off, limit, recipients and delivery.

- **Address:** `mon-alertrules`. **Who:** Everyone except Employee. **Stories:** E2.
- **Top right:** Notification settings.
- **Table "Alert types":** On, Alert, Fires when, Recipients, Delivery.
- **Pop-up "Edit an alert rule":** Fires when (text); Recipients (roles) (text); Delivery (one of: Instant, Daily digest). Buttons: Save.
- **Empty:** "Nothing here yet." **Error:** "Couldn't load this page." with a "Try again" button.

#### S73 · Shifts and Breaks

Allowed shifts per team with grace, and the break policy.

- **Address:** `mon-shifts`. **Who:** Everyone except Employee. **Stories:** D13, D14.
- **Top right:** Add a shift.
- **Table "Shifts per team":** Team, Permitted shifts, Grace.
- **Empty:** "Nothing here yet." **Error:** "Couldn't load this page." with a "Try again" button.

#### S74 · Audit Trail

Who did what and when, with chips for Live view, Media export, Settings, Support access and Blur. Kept 5 years; nobody can edit or delete it.

- **Address:** `set-audit`. **Who:** Super Admin, Admin. **Stories:** J6.
- **Top right:** Download.
- **Filters:** All, Live view, Media export, Settings, Support access, Blur.
- **Table "Entries":** When, Who, What, Detail.
- **Empty:** "No audit entries yet." **Error:** "Couldn't load this page." with a "Try again" button.

### Before sign-in and system pages

#### S75 · Sign in

One sign-in for both sites, with nothing to choose. Brand panel on the left, form on the right.

- daydesk.in, monitor.daydesk.in and work.daydesk.in all lead someone who isn't signed in here.
- Someone with one module lands in it from any address. Someone with both lands in the module of the address they used; from plain daydesk.in in the one they used last in this browser, and in Monitor the first time.
- A link to a page still opens that page after the sign-in. The prototype's Monitoring or Work button is gone (docs/decision-log.md, 24 Dec 2026).
- On the live site Cloudflare Turnstile checks that a person signs in. Mostly nothing shows. When Cloudflare asks something, its box stands above the button.

- **Address:** `sign-in`. **Who:** Anyone not signed in. **Stories:** J1, J3.

#### S76 · Accept an invitation

Choose a username and password, then two-factor if the role needs it, then the set-up checklist (Super Admin) or the first page.

- **Address:** `invite`. **Who:** Anyone not signed in. **Stories:** A2.

#### S77 · Expired invitation

Says invitations last 7 days and whom to ask.

- **Address:** `invite-expired`. **Who:** Anyone not signed in. **Stories:** A2.

#### S78 · Account locked

Shown to everyone in the company from day 8 of an unpaid invoice, on both sites. Export stays available to the Super Admin.

- **Address:** `locked`. **Who:** Everyone in a locked company. **Stories:** J7.

#### S79 · Page not found

A short line and a button to the person's first page. Also used for a record the person may not see, so nothing hints that it exists.

- **Address:** `notfound`. **Who:** Everyone. **Stories:** —.

---

## 8. Rules

### 8.1 The editor

One page with five numbered blocks on the left. On the right, a panel that stays in view: the rule as one plain sentence, how many people and devices it covers, how often it would have fired yesterday, and warnings. Under 1,100 px wide the panel moves below the blocks.

**Block 1, Type, and block 2, What triggers it** (13 types):

| Type | What the person fills in | Starting value |
|---|---|---|
| Website or app used | Site, app or category; for at least (minutes) | 2 minutes |
| Used something outside the profile | Which productivity profile: whichever applies to each person or device, the one for the whole company, or one that is named. What to watch for: what it marks unproductive, everything outside it, or (for one that is named, and for the whole company) everything it lists. For at least (minutes) | Their own, unproductive, 5 minutes |
| Word seen on screen | Word or phrase; only in these apps (optional) | — |
| Idle too long | Idle longer than (minutes) | 30 |
| Late start or early finish | Grace (minutes) | 15 |
| Activity outside working hours | From, To | 22:00 to 06:00 |
| USB device or printing | Tick: USB storage, Printing, Scanning | — |
| Failed Windows sign-ins | Failed sign-ins; within (minutes) | 3 in 10 |
| Private time over the limit | Minutes a day (company limit shown). Interactive only | 60 |
| Device offline or silent | Silent for (minutes, during shift) | 15 |
| Someone else may be on this device | Mismatch lasts at least (minutes). One-person and multi-user devices only | 10 |
| DayDesk stopped or removal tried | Tick: Stopped, Blocked by antivirus or firewall, Removal attempted | — |
| Word copied to the clipboard | Word or number. Doesn't fire until clipboard logging is on; the editor says so | — |

"Used something outside the profile" is worked out by the site from what devices send every few minutes, so it can fire a few minutes later, holds for every version of the Windows program, and follows a change of the profile at once. "Outside" is what no list names that counts there, and what is marked unproductive. Windows' own parts, DayDesk and a browser without a website are never outside. Where no list has anything on it, nothing is. Private time never counts, whether it is told before or after, and with "only while" a visit counts from the moment at which the condition begins. Someone who doesn't see whom a profile is for sees "a profile you can't see" instead of its name. For the kinds that are about a person (late or early, Private time, device silent, someone else at the device) the page says how many of the devices are shared, where they never fire. A lock, a warning or a picture is only asked for within 15 minutes of what happened. A profile that a rule names can't be removed before the rule. The page of a profile lists the rules that name it, and starts a new one.

**Blocking or asking by profile.** Two actions belong to this kind of rule: "Block the site or app" and "Ask on screen whether it should be added". Only one of them can be ticked.

- **Try it first** is how both begin. Nothing is blocked or asked and nobody is told; the page of the rule lists for the last 7 days what it would have stopped, with how often, by how many people and devices, and when last. "For real" ends the trial. The list of rules shows "On trial".
- **For real.** What a list marks unproductive is blocked, and so is what no list names, if someone in the company had used it before the rule went live. Something that nobody had used before is asked about first, so that a new version of the billing program never just closes. Once a request is declined it is blocked, and asking again opens nothing until someone allows it. A rule that only asks blocks nothing after a "no" either: the window then says so.
- **Never stopped,** also when a list names them: Windows' own parts, printing, DayDesk, a browser without a website, and the sign-in pages of Google, Microsoft, Apple, Yahoo, Zoho, Salesforce, Okta, Auth0, OneLogin and Duo. An app is asked to close as with the X of its window, never ended by force.
- **Devices with an older version** of the Windows program can't do this. There the rule only tells, as it does without these actions, and the page names those devices.
- **Background mode:** what is blocked just doesn't open. Nothing is asked, only told.

"Word seen on screen" can include the 30 seconds before the word appeared in its recording.

**Block 3, Who it applies to:** the scope picker (section 9.1), monitored people only, and single devices whoever sits at them, such as a shared billing computer.

**Block 4, When it is valid:** No end date; Until a date (then shows as Expired and is kept); or Only while… with any mix of: during shift hours, outside shift hours, on chosen days, on devices used by, on chosen device ownership, when no task timer is running, when a chosen app is open. All ticked conditions must be true together. "Chosen" conditions open a small picker for the days, types or app.

**Block 5, What happens:** any number of actions together.

| On the device | Notes |
|---|---|
| Capture location now | Greyed with the reason while location snapshots are off |
| Take one screenshot | |
| Take a screenshot every minute for X minutes | 5, from 1 to 30 |
| Start a screen recording for X minutes | 2, from 1 to 10. Never with sound |
| Warn the employee on screen | Interactive mode only; skipped silently in Background mode |
| Block the site or app | Only with "Website or app used". If a site can't be blocked, an instant alert is raised instead |
| Lock the device | |

| Tell someone | Notes |
|---|---|
| Email their reporting manager | |
| Push notification to their reporting manager | |
| Push notification to chosen users | Pick one or more people who can sign in |
| Email to people or addresses you choose | The email box in section 9.2: search your users, or type any full address. Adding or changing one goes to the audit trail |
| Push notification to the employee | Interactive mode only. Background-mode people never get it |
| SMS to their reporting manager | Greyed until SMS is on in Template Master |

Example from the owner: push and email to the reporting manager, plus a screenshot every minute for 5 minutes, in one rule.

### 8.2 Saving a rule

1. Missing parts are listed together under "Can't save yet", each naming its block.
2. Saved: "Rule saved · active on devices within 1 minute". Some devices offline: "Rule saved, but 6 devices are offline and will get it when they reconnect."
3. A rule that tells someone gets its own message in Template Master at once, marked New until someone saves its wording.
4. Warnings in the panel: people in Background mode who won't see a warning; offline devices; devices with private accounts, where actions run only inside the work account; people with no reporting manager, whose messages go to the Admins in the app only.
5. Delete asks once. Alerts it already raised stay.
6. Roles that can view but not edit see the same page with everything locked and no Save.

### 8.3 What a rule message may contain

What happened, who, where, when, and a link into DayDesk. **Never a screenshot, recording, screen text or clipboard text**, because an outside address skips the permission checks. A Word-type rule names the rule, not the word found. Same as decision AD-19.

---

## 9. Shared parts

### 9.1 Scope picker

Used in the rule editor and in each user's viewing scope in User Master.

1. Two rows: **Include** and **Except**. Each has Add, and shows what was picked as small labels with a cross.
2. Include tabs: Whole company, Locations, Areas, Same area in several (for example "Front Desk" in three locations), Teams, People. Except tabs: Locations, Areas, Teams, People.
3. People has a search by name or User ID. "3 picked" counts as you tick.
4. Below: "Applies to 14 people on 12 devices", and See list.
5. Someone in both Include and Except is left out.
6. New people who join a picked location, area or team are covered automatically.
7. In User Master, people in the user's own teams are always added to the viewing scope.

### 9.2 Email box

Used wherever someone chooses who gets an email: the rule action above and "Send to" in a scheduled report.

1. **Search as you type.** The first letter already searches the company's own active users who have an email, never another company's. It looks anywhere in the name, preferred name, username, email (before the @), employee ID and designation. Several words can be in any order: "pillai mee" finds Meera Pillai.
2. The list shows up to 8 people, names starting with the typed letters first, each with email and designation and the match highlighted. Below it: "7 more. Keep typing to narrow it."
3. **Type any address in full.** If it isn't one of the users, the list offers "Use name@company.com · Not one of your users". It is then marked "outside address".
4. Click, or use the arrow keys and Enter. A comma or semicolon also adds a typed address. Several can be pasted at once.
5. Each choice becomes a small label with a cross. Backspace in an empty box removes the last one. The same person can't be added twice.
6. Nothing found: "No user matches. Type the full email address to use it."
7. Saving with half a name left in the box is refused, and the message names what was typed: "'meera p' is not a person or a full email address." A full address left in the box is added by itself.
8. A chosen user is stored as the person, not as text. If their email changes, messages follow; if they are deactivated, they stop.
9. A person in Background mode is never sent a rule message about themselves, even if someone picks them here or in "Push notification to chosen users". The delivery log shows it as skipped.
10. A scheduled report to an outside address shows a line before saving: "This report will leave your company." It goes to the audit trail.

---

## 10. Template Master and messages

### 10.1 Channels

| Channel | Starts | Who can switch it |
|---|---|---|
| In-app (bell) | Always on | Nobody |
| Browser push | On. Each person allows it once in their browser | Super Admin, Admin |
| Email | On. Security emails always go out, even when off | Super Admin, Admin |
| SMS | **Off** | Super Admin, Admin. A pop-up first explains cost and template registration |

A channel switched off for the company sends nothing, whatever each event says. On an iPhone, browser push works only after DayDesk is added to the Home Screen; My profile says so on iPhones. [Likely]

### 10.2 Events

| Event | Sent to | Push | Email | SMS |
|---|---|---|---|---|
| Two-factor turned on for your role | The person | Off | On, locked | Off |
| Two-factor was reset | The person | Off | On, locked | Off |
| A backup code was used | The person | Off | On, locked | Off |
| Wrong password 3 times | The account owner | Off | On | Off |
| Invitation to DayDesk | The new user | Off | On | Off |
| Password reset code | The person | Off | On | Off |
| Alert raised | Roles set on the alert; "Manager" means the reporting manager | On | On | Off |
| Request to remove DayDesk from a device | Super Admin, Admin | On | On | Off |
| Daily summary | Managers who switch it on | Off | On | Off |
| All seats are used (a device waits for a seat) | Super Admin | On | On | Off |
| Task assigned to you | The person | On | Off | Off |
| Task due tomorrow | The person | On | Off | Off |
| Task passed its estimate | The reporting manager | On | Off | Off |
| Timesheet waiting for approval | The approver | On | Off | Off |
| Timesheet approved or rejected | The employee | On | On | Off |
| Someone asks for an app or website | Those who may change productivity profiles | On | On | Off |
| **One per rule that tells someone** | Set in the rule | As in the rule | As in the rule | As in the rule |

**Add these eight, which the PRD needs and the prototype doesn't list**:

| Event | Sent to | Push | Email | SMS |
|---|---|---|---|---|
| You were mentioned in a comment | The person | On | On | Off |
| Uninstall approval code | The chosen approver | Off | On, locked | Off |
| Sign-in code | The person | Off | On, locked | Off |
| Seat request decided | Super Admin | On | On | Off |
| Payment reminder and lock | Super Admin | Off | On, locked | Off |
| Data export ready | Super Admin | On | On | Off |
| Scheduled report | Chosen people | Off | On | Off |
| Your dispute was accepted or rejected | The employee, Interactive only | On | Off | Off |

### 10.3 Editing a message

1. The list is by event, with chips: All, From rules, Monitoring, Work, People, Security. The Wording column says Default, Changed or New.
2. Opening an event shows one panel per channel: switch, wording, placeholders to click in, live preview, and Reset to default.
3. Push: title up to 50 letters, message up to 160. SMS shows its length and how many messages it will cost.
4. An unknown placeholder can't be saved; the message names it.
5. SMS has a box for the approved template ID (needed in India). Without it, that SMS waits.
6. Placeholders for all events: user name, company name, link, date, time. Extra ones fit the event, such as task name or alert name.
7. Placeholders for rules: employee name, display name, employee ID, manager name, device name, location, area, rule name, what happened, time, date, link, company name.
8. The delivery log keeps the last 7 days on screen: when, event, channel, to, result. A failure is retried once, then shown with its reason.

### 10.4 Starting wording for rules

| Channel | Wording |
|---|---|
| Push, manager and chosen users | **Rule name** / "Meera · DEX-0109 used Category: Shopping for 2 min on DEV-011 at 15:02." |
| Email, manager and chosen people or addresses | "Rule alert: rule name · person" / what happened, device, location, date, time, and "Open it in DayDesk" with the link |
| SMS, manager | "Rule name: person, what happened, device, time." |
| Push, employee (Interactive only) | "A reminder from [company]" / "Please keep to the work policy on this device. Tap to see the rule." |

---

## 11. Phone and small screens

Story J9. Everything works on a phone, Monitor and Work both. Desktop is the priority. Tested widths: 360, 768 and 1,280 px (standard §9.7).

1. **Under 900 px:** the menu slides in from the left behind a menu button.
2. **Under 640 px:** every table becomes a list of cards, one per row, with the column name on the left and the value on the right.
3. **Live view, screenshots and recordings:** one below the other as a list, never side by side. "Watch 4 at once" shows four pictures stacked. Tap one for live video.
4. Page buttons move under the title. Forms become one column. Pop-ups fill the screen.
5. Location selector and clock move into the slide-in menu.
6. Everything that can be tapped is at least 44 × 44 px.
7. No page scrolls sideways. Gantt and wide charts scroll inside their own box.
8. The home page shows Sign Out in the header (standard §9.3).

---

## 12. On the employee's device (Interactive mode only)

Stories B5, B7, C13 and E6. Small Windows windows in the same look as the prototype's "On the device" page. The monitoring notice (06-build-plan.md DC-3) appears once in both modes. In Background mode none of the windows below exist, except the uninstall window, which appears only if someone starts an uninstall.

| Window | Text | Buttons |
|---|---|---|
| Tray menu | Running task and time; Open My Work; Open My Day; Private time (hidden if not allowed) | Pause or Resume task timer |
| Task warning | "youtube.com isn't on the expected list for your running task P001-TSK-004. It isn't on any allowed list, so after 2 minutes this becomes an off-task alert for your manager." | This is for work (asks for a reason), OK, closing it |
| Rule warning | "Heads up. [Site or app] isn't allowed here at this time under your company's rules." | This is for work, OK, closing it |
| Not on your profile | "[Site or app] isn't on your productivity profile at [company]." With a box "Why do you need it? (optional)". When it was closed: "It was closed, because your company allows only what is on the profile." On a shared device "the productivity profile of this computer". Comes at once, once for each app or site until it is closed | Ask for it, Close it (or OK, when it was closed) |
| Idle question | "You were away 14m (10:52–11:06). What were you doing?" Meeting, Phone call, Break, Away from desk for work, and a note | Skip, Save |
| Alert on your account | The alert and its facts, with a box: "If this is wrong, tell your manager why. They accept or reject it." | Close, Send dispute |
| Private time, off | "Pause all capture for personal things. Shown in reports as Private time, not idle." and used today of 60m | Start private time |
| Private time, on | "Private time is on. Nothing is captured: no screenshots, apps, typing or live view. Capture never restarts on its own." | End private time |
| Private time, not allowed | "Private time is not available for your account." | OK |

**Blocked site:** in Interactive mode the page says "This site is blocked by your company." In Background mode the site doesn't open, with no pop-up (DC-6).

**Uninstall window (both modes):**

1. "Uninstalling needs approval from someone at your company." Box: Approver's User ID (8 digits). Button: Send code to approver.
2. Any wrong number, or one from another company: "Uninstall not approved. 4 tries left this hour." Never a hint why.
3. Box: Code from the approver. Button: Approve and uninstall.
4. After 5 tries: "Too many tries from this device. Try again in an hour. Every attempt has been reported to the company."
5. In the Windows program list it is always named "DayDesk Device Manager" (04-architecture.md section 3.4).

---

## 13. Settings menu

| Group | Pages |
|---|---|
| Company | Organisation Profile (with Export all data and Hand over Super Admin), Subscription, Location Master, Terminology Master, Company Defaults |
| People | User Master, Teams, Role Master, Security and Sign-in, Support Access |
| Monitoring | Capture Settings, Rules, Alert Rules, Shifts and Breaks, Productivity Profiles |
| Work | Fields, Task Types and Skills; Rates and Currencies |
| Messages | Template Master, Notifications, AI Connector (MCP) |
| Data | Set-up checklist, Import from spreadsheet, Data Retention, Audit Trail |

Employees have no Settings.

---

## 14. Starting rights by role

Yes = on. Off★ = off, a Super Admin can switch it on. — = never.

| Right | Super Admin | Admin | Manager | Branch Manager | Employee | View Only |
|---|---|---|---|---|---|---|
| Monitoring home, activity, apps | Yes | Yes | Yes | Yes | — | View |
| Alerts | Act | Act | Act | Act | — | View |
| Task-vs-activity check | Edit | Edit | Edit | Edit | — | View |
| Check on or off for a person | Yes | Yes | — | — | — | — |
| Device list | Edit | Edit | View | View | — | View |
| Rules and productivity profiles | Edit | Edit | View | View | — | View |
| Capture settings | Edit | Edit | View | View | — | — |
| Projects and tasks | All | All | Team | Team | Own | View |
| Task and project templates | Edit | Edit | Create, edit | Create, edit | View | View |
| Approve timesheets | Yes | Yes | Yes | Yes | — | — |
| Clients and rates | Edit | Edit | — | — | — | View |
| Budgets | All | All | Team | Team | — | View |
| Location, User, Teams | Edit | Edit | View | View | — | View |
| Role, Template, Terminology Master | Edit | Edit | — | — | — | — |
| Subscription, handover, full export, support access | Yes | — | — | — | — | — |
| Audit trail | Yes | Yes | — | — | — | — |
| Reports | Yes | Yes | Yes | Yes | — | Yes |
| ★ Screenshots, day replay | Yes | Yes | Yes | Yes | — | — |
| ★ Live view, screenshot and record buttons | Yes | Yes | Off★ | Yes | — | — |
| ★ Recordings | Yes | Yes | Off★ | Off★ | — | — |
| ★ Screen text, printed pages, scans, clipboard | Yes | Yes | Off★ | Off★ | — | — |
| ★ Export screenshots and recordings | Yes | Off★ | Off★ | Off★ | — | — |
| ★ Change retention | Yes | Off★ | — | — | — | — |
| ★ Approve an uninstall | Yes | Yes | — | — | — | — |

The PRD says sensitive rights start off for everyone but the Super Admin. The "Yes" marks for Admin, Manager and Branch Manager on ★ rows are **Demo Exports' own choices** in the prototype. A **new** customer starts with those off, and the Super Admin switches them on in Role Master. Branch Manager is Demo Exports' own added role too, so a new customer starts with five roles.

---

## 15. Screens and controls the standard adds

The prototype doesn't show these, but SaaS standard v8.1 asks for them. Build them from the same parts (sign-in card, panel, pop-up, table).

| # | Screen or control | What it has | Rule |
|---|---|---|---|
| X1 | Forgot password | One box for username or email. Always answers "If this account can reset its password, a code has been sent." | §5.2 |
| X2 | Enter code and new password | 6-digit code (10 minutes, 3 tries), new password, eye button to show it | §5.2, §5.4 |
| X3 | Sign in another way | A link under the form: email code. SMS joins when SMS is on | §5.4 |
| X4 | Set up two-factor | Choose authenticator app (QR picture and typed key) or email code; type one code to finish | §5.7 |
| X5 | Backup codes | Shown once after set-up, for Super Admins. Download and "I've saved them". Others see "Lost your phone? Ask an Admin to reset two-factor." | §5.7 |
| X6 | Change password at first sign-in | New password twice; nothing else opens first | §5.2 |
| X7 | Add a user: password choice | "Set password now" (off: an invite link is sent). When on: password twice and "Must change password at first sign-in" (off) | §5.2 |
| X8 | My sessions, in My profile | Device, browser, place, signed in, last active; Sign out other devices | §5.5 |
| X9 | Everyone's sessions, in Security and Sign-in | Same list for all users, tick and Sign out. Super Admin only | §5.5 |
| X10 | Automatic sign-out, in Security and Sign-in | After inactivity (8 hours to start) and/or at a fixed time. Super Admin only | §5.5 |
| X11 | Role two-factor choices, in Role Master | Off, Optional or Mandatory; methods; remember this computer; "12 of 15 users set up". The prototype's switch On means Mandatory | §5.7 |
| X12 | Hand over Super Admin | Pick the new Super Admin, pick the old one's next role, code to both people | §5.6 [NN] |
| X13 | Session ended | "You've been signed out. Sign in again." then back to the page they were on | §5.5 |

A wrong sign-in says "Sign-in details incorrect. 2 tries left before a 15-minute wait." A Super Admin's email is shown but can't be edited (§5.6 [NN]).

---

## 16. Starting values shown on screens

| Where | Value |
|---|---|
| Screenshots | Every 5 minutes; shared devices 15. Choices from 1 minute to 4 hours |
| Idle after | 5 minutes |
| Private time | 60 minutes a day |
| Task timer | Pauses when idle; stops by itself after 10 hours |
| Off-task limits | 10 minutes if allowed but not expected; 2 minutes if on no allowed list |
| Rounding, discard idle, clipboard, location, live view sound | Off |
| Manager sees | Whole reporting chain |
| Late login grace | 15 minutes |
| Breaks | 60 minutes a day in total, 15 minutes grace, over-break alert on. The lunch 45 and 3 × 10 in the prototype are Demo Exports' own policy; the screen holds a lunch limit, short breaks and a daily total |
| Live view | Asks at 4:30, ends at 5:00, 25 streams at once per company |

| Alert | Fires when | Goes to | How |
|---|---|---|---|
| Late login | Shift start + 15 minutes | Manager | Daily digest |
| Long idle | Over 30 minutes | Manager | Daily digest |
| Unproductive apps | Over 20 minutes a day | Manager | Daily digest |
| Failed device sign-ins | 3 in 10 minutes | Admin, Super Admin | Instant |
| Tampering | Program stopped; one alert per 10 minutes | Admin, Super Admin | Instant |
| Device silent | No contact for 15 minutes in shift hours | Admin | Instant |
| Unmatched Windows account | New account on a company-owned multi-user device | Admin | Instant |
| Possible other user | Habits far from the last 30 days | Manager, Admin | Instant |
| Over break | Longer than the policy | Manager | Daily digest |
| Private time over limit | Over 60 minutes a day | Manager | Daily digest |
| Uninstall attempt | Every attempt | Super Admin, Admin | Instant |
| Task over estimate | Over by 10% | Manager | Daily digest |
| Over budget | 100% used | Manager, Admin | Instant |

The daily digest goes out at 18:00. Other starting values are in 04-architecture.md section 21.

| Data | Kept for (start) | Choices |
|---|---|---|
| Screenshots and their text | 3 years | 1 to 5 years |
| Recordings | 6 months | 6 months or 1 year |
| Activity | 5 years | 1 to 5 years |
| Printed-page images and scans | 1 year | 1 to 5 years |
| Clipboard log | 3 years | 1 to 5 years |
| USB, network, failed sign-ins, location, print and scan logs | 3 years | 1 to 5 years |
| Audit trail | 5 years | Fixed |
| Work data | While a customer, then 90 days | Fixed |

---

## 17. Where the product should differ from the prototype

The picture test (04-architecture.md section 23) ignores these, and only these.

**Left out**

1. Prototype tools, "View as", the coverage map, the on-PC simulator page, "Reset demo data", "Back to the prototype", and every button starting "Demo:".
2. The accent colour picker. The product is copper only; the colour stays a single setting in `tokens.css`, so it can be switched on later.
3. The old Product Admin pages.
4. "Prototype: this screen is showing its … state" and demo codes or hints beside fields.

**Changed**

5. The clock and "today" are real, not fixed at 22 Dec 2026.
6. "Due in (days)" becomes a date picker, as do Start date, From and Ends.
7. Recipients in an alert rule become a role picker, not typed text. "Fires when" becomes the alert's own number boxes.
8. "Fired yesterday" and "Would have fired" are counted from real data.
9. Set-up checklist and Role Master open only for Super Admin and Admin (PRD section 3.2). The prototype also lets some other roles look.
10. Printed pages, Scans and Clipboard follow their own sensitive right (PRD section 3.2).
11. Sentences about a person use their name or "their", never "his" or "her".
12. Backup codes only for Super Admins (X5).
13. Tap sizes, clock and Sign Out on phones as in section 11.
14. Fonts are served by DayDesk, not Google.
15. The country, currency and time zone lists are complete, not samples.

**Added**

16. Everything in section 15 and the eight events in section 10.2.
17. Board view: cards can be dragged to another column. On a phone, a status menu on the card does the same.

---

## 18. Changes to the PRD

These are the owner's newer decisions. They win over 01-prd.md v5.1 (04-architecture.md section 15.1).

| # | PRD place | Now | Decided |
|---|---|---|---|
| P1 | J9: no live view or screenshots on phones | Every Monitor and Work screen works on a phone, stacked as a list | 22 Dec, 12:44 |
| P2 | E1: rule types | 12 types, adding: someone else may be on this device, DayDesk stopped or removal tried, word copied to the clipboard | 22 Dec, 12:58 |
| P3 | E1: actions | Tell-someone actions are now email or push to the reporting manager, push to chosen users, email to chosen people or typed addresses, push to the employee (Interactive only), SMS to the reporting manager; any mix with capture actions | 22 Dec, 12:58 |
| P4 | Section 10: email and in-app only | Browser push added (on). SMS added (off) | 22 Dec, 12:58 |
| P5 | 3.2: Template Master | Also holds every push, email and SMS wording, with placeholders; each rule that tells someone appears by itself | 22 Dec, 12:58 |
| P6 | A3: user details | Adds preferred name, mobile number, employee ID, designation and reporting manager | 22 Dec, 12:58 |
| P7 | E2, E5: "manager" | Means the reporting manager in User Master. It decides who gets notices and approvals, never who can see what. None set: Admins, in the app only | 22 Dec, 12:58 |
| P8 | F11, G6 for Background mode | Timesheets show task timers and typed time only; Untagged time is hidden | 22 Dec, 12:44 |
| P9 | A7 and the console | A separate, plain site, never linked from customer sign-ins | 22 Dec, 12:44 |
| P10 | Settings | Standard §8 names and headings (section 13) | 22 Dec, 12:58 |

---

## 19. What was added to the design system

All built from existing tokens. No new colour, font, corner or shadow.

| Addition | Built from |
|---|---|
| Location selector, clock and update bar in the top bar | Header input, monospace text, accent |
| Day bar and timeline with patterns | Status colours plus stripes |
| Screenshot tile, live view stage, four-tile wall | Card, dark shell colours |
| Rule type cards and numbered blocks | Card with accent top line |
| Scope picker labels | Existing chips |
| Email box with user search | Text input, chips, list rows |
| "This rule says" panel | Card, kept in view |
| Message editor with preview | Form fields, card |
| Phone cards for table rows | Table, small uppercase labels |
| On-PC windows | Dark header, card |

---

## 20. Decisions made in this stage

| Date | Decision | Why | Turned down |
|---|---|---|---|
| 21 Dec 2026 | Rail holds Monitor and Work only; Reports, Account and Settings are shared pages | The owner: simpler | A rail icon for each |
| 21 Dec 2026 | A proper Settings area; nothing to configure in module sidebars | The owner: sidebars were crowded | Settings inside each module |
| 22 Dec 2026 | Phone works for everything; desktop first | The owner | Computer only for live view |
| 22 Dec 2026 | Smallest width 360 px | Standard §9.7 [NN] | 400 px from the design brief |
| 22 Dec 2026 | Console plain and separate | Standard §24 [NN]; the owner agreed | Console in the prototype's look |
| 22 Dec 2026 | Rule editor is one page with five blocks and a live sentence | Easy to check before saving | Step-by-step wizard |
| 22 Dec 2026 | One scope picker for rules and viewing scope | Learn it once | Two pickers |
| 22 Dec 2026 | Background-mode messages: never about the person themselves; the Super Admin still gets alerts about others | Approved with this document (was S-2) | No messages at all |
| 22 Dec 2026 | Rule messages carry a link, never a picture or screen text | Approved with this document (was S-3, AD-19) | Picture in the email |
| 22 Dec 2026 | Copper only, no colour picker | Approved with this document (was S-4) | Changeable accent |
| 22 Dec 2026 | Email boxes search the company's users by any letter, and accept any full address | Asked for by the owner, 13:37 IST | Typed text only |
| 22 Dec 2026 | Conditions in "Only while" are joined by "and" only | A longer formula is easy to get wrong | "And / or" builder |
| 22 Dec 2026 | Template Master by event; push and email on, SMS off | The owner | Fixed wording |
| 22 Dec 2026 | Work carries no monitoring content for Background-mode employees; the notice tells them (DC-3) | PRD B5, F3 | A shorter version of the same text |

---

## 21. Open questions

None blocks the build.

| # | Question | Why it matters | Blocks build | Who answers | Raised |
|---|---|---|---|---|---|
| S-1 | Which SMS provider, and who registers the sender and templates (DLT)? Same as A-5 | SMS stays off until then | No | The owner | 22 Dec 2026 |

---

## 22. SaaS standard check (v8.1)

| Rule | Status |
|---|---|
| §5.1, §7.3 [NN] username and User ID unique across the product | Met: User Master, My profile |
| §5.6 [NN] Super Admin safeguards | Met: S50, S53, X12 |
| §9.7 [NN] 360, 768 and 1,280 px | Designed for. Prototype checked at 360 px with no sideways scroll on any customer screen; 44 px tap size is left to the build |
| §16 [NN] industry-neutral | Met: Location, Area, Team, Project and Task can be renamed; no industry words in the product text |
| §24 [NN] plain console | Met by leaving it out of this look |
| §8 Settings names | Followed |
| §9.2 to §9.6 top bar, clock, refresh, update bar | Followed |
| §11 channels and templates | Followed |

[NN] conflicts: none. [DEFAULT] overrides: §8.1, Settings opens on a page of cards with search, because the owner chose it on 21 Dec.

---

## 23. New terms

| Term | Meaning |
|---|---|
| Push notification | A short message that pops up on a computer or phone even when the site is closed. Same worldwide |
| Placeholder | A blank in a message that fills itself, like employee name. Same worldwide |
| DLT (Distributed Ledger Technology registration) | India's compulsory registration of SMS senders and message texts. India only |
| Scope picker | The box where you choose which people and devices something applies to |
| Design freeze | The point after which screens change only by a written decision. Same worldwide |

---

## 24. Gate check: Branding & UI/UX Design (screen-list part)

| Item | Result |
|---|---|
| Every role's journeys listed | MET (section 5) |
| Every screen listed | MET (82 screens, 13 extra from the standard, device windows) |
| All 98 version 1 stories placed | MET (section 7; B5 and C13 in section 12; J9 in section 11; A1, A7, A8 and B8 in the console) |
| Four states per screen | MET (sections 4 and 7) |
| Design frozen | MET in the prototype, version `1797927072-f0de`, approved by the owner on 22 Dec 2026 |

**GATE READY.**
