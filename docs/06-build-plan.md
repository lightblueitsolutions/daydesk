# docs/06-build-plan.md

Changelog: v1.6 (23 Dec 2026): M6 wakes a PC with an empty message, no signing key (AD-25). v1.5 (23 Dec 2026): start text records the owner's order on merges and production releases. v1.4 (22 Dec 2026): one file bucket; file screens are checked on production as Demo Exports, not on previews (AD-24). v1.3 (22 Dec 2026): email through Zoho CPaaS instead of Resend (AD-23). v1.2 (22 Dec 2026): section 2 rule 10 and M0.1 say how database changes reach production (AD-21). v1.1 (22 Dec 2026): daydesk.in confirmed bought (Q-3 closed); agent named "DayDesk Device Manager" (DC-1); M18 site rules can Block or Allow-and-alert in both modes; approved by the owner 22 Dec 2026. v1 (22 Dec 2026): first full build plan. DayDesk is built as a **disclosed** monitoring product (the owner's decision, 22 Dec 2026): the program is visible to the person on the PC and staff are told their company PC is monitored. This replaces the earlier hidden design. Supersedes the partial `06-build-plan-work.md`.

| | |
|---|---|
| Product | DayDesk (DD) |
| Document | Release & sprint plan (full product) |
| Version | 1.6 |
| Date | 22 Dec 2026 |
| SaaS standard followed | v8.1 (16 Dec 2026) |
| Status | Approved by the owner, 22 Dec 2026 |
| Owner rule | Never mention the owning company |
| Built from | 01-prd.md v5.1, 02-tool-map.md v1.5, 03-screens.md v1.2, 04-architecture.md v2.15, 05-decisions.md v9, prototype version 1797927072-f0de |

---

## 1. The design change that makes DayDesk disclosed

DayDesk keeps every capability it was designed with. What changes is that a person on a monitored PC can tell the program is there and has been told the PC is monitored. These seven changes replace the hidden parts of the earlier design. **They belong in `05-decisions.md` and `01-prd.md` too; those are updated in their own threads. For the build, this section wins.**

| # | Change | Replaces |
|---|---|---|
| DC-1 | The program is always listed in the Windows installed-programs list under its real name, "DayDesk Device Manager". | The "hide from the Programs list" goal (Feasibility spike #4); PRD B5 "not in the normal Programs list" |
| DC-2 | "Background mode" becomes **Quiet mode**: no pop-ups or tray menu bother the person, but the program is listed (DC-1) and the person was told (DC-3). It is not invisible. | PRD B5 "no icon, window, pop-up, tray or taskbar item" as a secrecy goal |
| DC-3 | A one-time **monitoring notice** when a PC is set up and at the first Windows sign-in on a monitored account: it says the PC is company-owned and monitored, lists what is captured (including that screens may be viewed live), names the employer as the controller, and is acknowledged. | PRD "no consent/notice screen" |
| DC-4 | The program does **not** try to get past antivirus. It is code-signed before the pilot and openly added to the customer's allow-list. Defender seeing it is fine. | Tool-map posture "runs unsigned so it isn't caught"; Feasibility spike #2 as an evasion test |
| DC-5 | DayDesk ships a short **data-protection notice** and records the employer's lawful basis (monitoring of company devices for work). Retention limits already in the PRD stay. | The earlier instruction to set the data-protection law aside, for this version |
| DC-6 | When a site is blocked: in Interactive mode a page says it is blocked by company policy and names DayDesk; in Quiet mode the site simply doesn't open, with no pop-up. Blocking itself works in both modes. | PRD "In Background mode the site doesn't open and DayDesk's name isn't shown" as a secrecy goal |
| DC-7 | Live view: the one-time notice (DC-3) states that screens may be viewed live. No separate secrecy ("never any sign on the employee's PC") is designed in. | PRD D5 "never any sign on the employee's PC" as a secrecy goal |

Unchanged: screenshots, activity, app and site history, typing and click counts, live view, recordings, screen text, print, scans, USB, network, location, failed sign-ins, all reports, rules and alerts, and the full admin and manager view. Employee-owned (BYOD) PCs keep AD-13: whole-PC signals stay off there until spike #3's report is read.

---

## 2. What a milestone is, and the rules for the build

**A milestone is a finished, clickable slice of the product.** This plan has 38, in eight groups. Two groups (the website and the Windows program) can be built at the same time after the foundation.

1. The build decides by `04-architecture.md` section 15 and logs each choice in `docs/decision-log.md`.
2. The owner approves this plan once. He doesn't review code or approve milestones, and tests at the end (his order, 22 Dec 2026, AD-14).
3. Every change is a pull request (a proposed change, checked before it joins the product). It merges only when all checks pass.
4. A fresh Claude reviews each milestone for security and PRD match; findings are fixed before the merge (AD-15 keeps the four hard stops).
5. **Database part first, screens second.** One database, so a preview can't show a screen whose table hasn't reached production. Each milestone adds its tables and rules first, then its screens. Previews also have no files (AD-24), so screenshots, recordings and attachments are tested with stand-in files, then checked on production as Demo Exports.
6. Tests run on a temporary database with at least two made-up customers (AD-06), never production.
7. Each PRD section-7 line for a story becomes a test: normal path, edge cases and exact failure text.
8. Each milestone updates `docs/progress.md` so work continues after a break.
9. The four hard stops (`04-architecture.md` section 15.4) stay: spending or opening an account; changing real customer data once the pilot's data is in; an [NN] rule that can't be met; messaging real people outside Demo Exports, and going live.
10. **Database changes have one route to production:** Supabase's GitHub connection applies them on merge (`04-architecture.md` section 9, AD-21). Never add a GitHub job that applies them, and never apply one by hand. Once the pilot's data is in, the owner's yes and that day's backup come before the merge.

**"Done" for every milestone, on top of its own list:**

- [ ] All its tests pass, and all earlier tests still pass.
- [ ] Each new screen has its normal, loading, empty and error states.
- [ ] Each new screen passes the picture test at 1,280 pixels, light and dark (2% at most, except the differences allowed in `03-screens.md` section 17), and works at 360 pixels.
- [ ] Each new table has its security rules from the start; customer B can't read or change customer A's rows.
- [ ] Every data change goes through a checked function and leaves an audit row.
- [ ] The production site was opened after release and works.

---

## 3. What the owner does before day one

These need his identity, his card or his PCs. Key **names** only; values go straight into the tool, never into chat.

| # | Task | Why |
|---|---|---|
| 1 | Confirm he owns daydesk.in (Q-3) and can set its records; point it at Vercel and Zoho CPaaS | Addresses, email |
| 2 | Open the Supabase project (Mumbai), Vercel Pro, Sentry, Zoho CPaaS (India) and the Cloudflare account (R2 files + TURN live video) | The product runs on them |
| 3 | Create the private GitHub repository | Code |
| 4 | Check the GitHub plan: protecting the main branch of a private repo [needs a paid plan](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches); automatic checks have a [monthly compute limit](https://docs.github.com/en/billing/concepts/product-billing/github-actions) a long unattended build can exceed | Checks and branch protection |
| 5 | Paste the keys in `04-architecture.md` section 8 into the places named there | Everything |
| 6 | Keep one Windows 10 and one Windows 11 PC on, awake, with Claude Code desktop and Remote Control, during the Windows milestones (M1–M7, M13, M14) | The Windows program can't be built or tested from the cloud |
| 7 | Save the Product ID and set up the console sign-in | Console |
| 8 | At the end: sign in, click through, say go live | Go-live |

**Honest limit on "no interference":** Claude Code's auto mode [blocks some actions by default](https://code.claude.com/docs/en/permission-modes) — production releases, production database changes, and merging a pull request no person has approved. When it blocks one, the work can pause until the owner answers. Expect some questions, mostly in M0 and at the first production release. When a usage limit is reached, a cloud thread [waits and continues on its own when the limit resets](https://code.claude.com/docs/en/claude-projects); leave "Continue threads automatically" on.

**Biggest schedule risk:** the Windows program needs the owner's Windows PCs on and awake. If they are off, the Windows milestones wait; the website milestones carry on.

---

## 4. The milestones

Size is in sessions (one working run of Claude Code). Over two sessions, it splits.

### Group A — Foundation (build first, in order)

#### M0.1 · Project set-up and first release — 1 session
- **Goal:** a blank DayDesk page goes from a change to the live site through every check.
- **Screens / Stories / Tables:** none.
- **Tests:** (1) Given a change with a failing test, when proposed, then it can't merge. (2) Given all checks passing, when merged, then the live site shows it. (3) Given a key value typed into a file, when proposed, then the secret check fails and names the file. (4) Given a live-site error, when it happens, then Sentry gets it without personal data.
- **Done when:** format, type, test, build and secret checks run on every change; the temporary test database starts and deletes itself; a failing check blocks the merge; one harmless database change, once merged, is seen applied in production exactly once; `docs/progress.md`, `docs/decision-log.md` and rollback steps exist.

#### M0.2 · Look and frame — 1–2 sessions
- **Goal:** the frame around every screen matches the prototype.
- **Screens:** rail, sidebar, top bar, shared parts; S79 Page not found.
- **Stories / Tables:** none.
- **Tests:** (1) Given the prototype and the product at 1,280 px, when compared light and dark, then 2% or less difference. (2) Given an address that doesn't exist, when opened, then S79 shows with a button home. (3) Given only a keyboard, when a person moves through the menu, then every link is reachable.
- **Done when:** `tokens.css` and `console.css` copied unchanged and the only source of colours; fonts served by DayDesk; tables, forms, pop-ups and the four states exist as shared parts.

#### M0.3 · Customers kept apart — 2 sessions
- **Goal:** two customers share one database and can't see each other.
- **Screens:** none.
- **Stories:** none (this is the base every story stands on).
- **Tables and rules:** `entities`, and the audit trail (`audit_log`, add only). The customer, role and scope checks (`04-architecture.md` section 5.1); the two-factor check joins in M0.5.
- **Tests:** (1) Given customers A and B, when a user of A asks for a row of B by exact ID, then "not found". (2) Given a Manager with one team, when they list anything, then only their scope shows. (3) Given an audit row, when anyone edits or deletes it, then the database refuses. (4) Given a new table added without the A-against-B rule, when the checks run, then they fail.
- **Done when:** the A-against-B test runs over every table; Demo Exports Private Limited exists with made-up data only, marked demo and left out of usage totals.

#### M0.4 · Sign in and invitations — 2 sessions
- **Goal:** an invited person can join, sign in and recover a password.
- **Screens:** S75, S76, S77; X1, X2, X3, X6, X13.
- **Stories:** J1, J3.
- **Tables and rules:** `users`, `user_logins`, `sign_in_codes`, `sessions`. Codes stored scrambled, end after 10 minutes.
- **Tests:** (1) Given an invitation 8 days old, when opened, then S77 says expired. (2) Given one wrong password, when sent, then "Sign-in details incorrect. 2 tries left before a 15-minute wait." (3) Given three wrong passwords, when the third is sent, then a 15-minute wait and an email to the owner. (4) Given an unknown email on Forgot password, when sent, then the same answer as a known one. (5) Given a reset code used once, when used again, then refused.
- **Done when:** username and email unique across the whole product; sign-out ends the server session; preview links accept Demo Exports users only; one sign-in serves both sites, with the Monitoring link hidden for Work-only users.

#### M0.5 · Two-factor, sessions and handover — 2 sessions
- **Goal:** sensitive accounts need a second step; Super Admin can be handed over safely.
- **Screens:** S43, S50, S64; X4, X5, X8, X9, X10, X11, X12.
- **Stories:** J2.
- **Tables and rules:** `two_factor_methods`, `roles`. The two-factor check now applies to every table.
- **Tests:** (1) Given a role with two-factor Mandatory, when a person signs in without it set up, then nothing else opens until they set it up. (2) Given a backup code used once, when used again, then refused. (3) Given a handover, when only one of the two codes is entered, then nothing changes. (4) Given a finished handover, when it completes, then exactly one Super Admin and an audit row. (5) Given 8 hours idle, when it passes, then X13 shows and signing back in returns to the same page.
- **Done when:** authenticator secrets encrypted; a Super Admin's email is shown but not editable; each person can sign out their other devices.

#### M0.6 · Places, teams, roles, words, approvers — 2 sessions
- **Goal:** a company describes itself in its own words and sets its roles.
- **Screens:** S47, S48, S52, S54, S57, S58.
- **Stories:** A5, E8.
- **Tables and rules:** `locations`, `areas`, `teams`, `terminology`, `roles`, `approver_settings`.
- **Tests:** (1) Given a location with 12 people, when deleted, then refused with the number to move first. (2) Given "Project" renamed to "Job", when any screen opens, then it says "Job". (3) Given a 31-letter word, when saved, then "Couldn't save. The word can be 1 to 30 letters." (4) Given an Admin, when they grant a role a right they don't hold, then refused. (5) Given an approver who is deactivated, when something needs approval, then anyone in that approver role can act, and with none set, "No approver is set for this role. Ask your admin."
- **Done when:** a new role starts as a copy; the Super Admin role can't be edited, renamed or deleted; new customers start with sensitive rights off except Super Admin.

#### M0.7 · Users, viewing scope, checklist, audit screen — 2 sessions
- **Goal:** an Admin can add, change and remove people, and see who did what.
- **Screens:** S45, S53, S74; X7.
- **Stories:** A2, A3, J6.
- **Tables and rules:** `scope_sets`, `scope_items`. The shared scope picker (AD-12).
- **Tests:** (1) Given a username used by another customer, when typed, then "This username is already used in DayDesk." (2) Given a Manager limited to one location, when they open User Master, then people elsewhere don't appear. (3) Given the only Super Admin, when someone deactivates them, then "You can't deactivate the only Super Admin. Hand over first." (4) Given a first location saved, when the checklist opens, then that step is ticked. (5) Given the audit trail, when an Employee opens its address, then S79.
- **Done when:** the scope picker does locations, areas, teams, chosen people and exclusions; the 8-digit User ID never changes; deactivated people keep their history.

### Group B — Windows program and capture (after M0.3; needs the owner's Windows PCs)

Each milestone that uses an unproven Windows ability starts with a short trial on a real PC; if it fails three ways, the build writes the PRD's fallback and carries on (section 15.3).

#### M1 · The program joins and stays alive — 2 sessions (riskiest; build first in this group)
- **Goal:** the program installs, appears, keeps running, and is visible.
- **Screens:** S13 All PCs (Unassigned), S14 One PC (health, clock).
- **Stories:** B1, B6, B10.
- **Tables and rules:** `enrolment_codes`, `device_keys`, `pcs`. Enrol and check-in through the Windows-only checked functions (`device_enrol`, `device_check_in`); never the master key (AD-11).
- **Tests:** (1) Given the installer run on a PC, when it finishes, then the PC shows as Unassigned within 2 minutes. (2) **Given a monitored PC, when the Windows installed-programs list is opened, then "DayDesk Device Manager" is listed under that name (DC-1).** (3) Given the program stopped, when it is stopped, then it restarts and writes a tamper event, one alert per 10 minutes. (4) Given a clock 12 minutes off, when it checks in, then the PC is flagged and server time is used.
- **Done when:** the agent is code-signed or, for internal trials only, clearly listed unsigned, never hidden; a device key can be cancelled and the value is never shown; check-in carries settings already worked out server-side.

#### M2 · PC set-up, people and the notice — 2 sessions
- **Goal:** a PC is tied to a use, an owner, an area and a person, and the person is told it is monitored.
- **Screens:** S14 One PC (set-up), parts of S53.
- **Stories:** B2, B3, B4, B5, B11, A9, D22.
- **Tables and rules:** `pc_accounts`, `pc_hardware`; `users` mode fields. `pc_assign`, `pc_account_match`, `user_deactivate`.
- **Tests:** (1) Given a monitored account, when a person first signs in to Windows, then the one-time monitoring notice shows what is captured and is acknowledged (DC-3). (2) Given Quiet mode, when the person uses the PC, then no pop-up or tray appears, but the program stays listed (DC-2). (3) Given a Multi-user PC, when a new Windows account appears, then it is "Unmatched", captured as unmatched, and an alert fires. (4) Given the only Super Admin, when deactivated, then refused; a person with a running task timer, when deactivated, then the timer stops. (5) Given a not-monitored person, when a Personal PC is assigned, then a warning and the PC captures for nobody.
- **Done when:** Company-owned watches all accounts, Employee-owned only the chosen work account(s) with whole-PC signals off (AD-13); mode follows person then role then location then company, never team; the notice text ships with the product (DC-5).

#### M3 · Activity: worked, idle, apps and sites — 2 sessions
- **Goal:** the day's worked, idle and attendance figures, and the app and website list, are right.
- **Screens:** S05 People, S06 One person's day.
- **Stories:** C1, C2, D2.
- **Tables and rules:** `activity_minutes`, `app_usage`, `daily_summaries`. `device_upload_batch`; the Summaries job.
- **Tests:** (1) Given a signed-in PC with input, when 5 minutes pass with no input, then those minutes are idle from the start of the gap. (2) Given overnight work, when the day is worked out, then it counts on the shift start date. (3) Given a private/incognito window, when used, then the app name is logged and the site address when Windows allows it. (4) Given a PC offline, when a report cell has no data, then "No data: PC offline", not zero.
- **Done when:** screens read `daily_summaries`, not raw minutes; a person on two PCs at once counts once, on the PC with more input; uploads arrive within 5 minutes (AD-09).

#### M4 · Typing, clicks and the manager view — 2 sessions
- **Goal:** typing speed, click rate and mouse-active minutes, and managers seen like everyone else.
- **Screens:** S09 Typing and mouse, parts of S05.
- **Stories:** C3, D21.
- **Tables and rules:** `activity_minutes` counts; the Summaries job.
- **Tests:** (1) Given fewer than 5 typing minutes, when the speed is shown, then "—", not 0. (2) Given 1,000 key presses over 40 typing minutes, when the speed is shown, then 5 words per minute (presses ÷ 5 ÷ typing minutes). (3) Given a manager, when a manager opens monitoring, then they see their own data and their reportees' per the company's chain setting. (4) Given a manager with no reportees, when they open it, then own data and viewing scope only.
- **Done when:** employees never see their own typing speed; a typing minute needs at least 10 key presses.

#### M5 · Screenshots, recordings, day replay, blur — 2 sessions
- **Goal:** screenshots and recordings are captured, shown and controllable, and a file opens only through a short link.
- **Screens:** S10 Screenshots, S11 Recordings, S69 Capture Settings.
- **Stories:** C4, C5, C6, D3, J10.
- **Tables and rules:** `capture_settings`, `screenshots`, `recordings`. Files on R2, links valid ~5 minutes (AD-04). `capture_save`, `device_media_done`, `media_link`, `screenshot_blur`, `record_start`.
- **Tests:** (1) Given a person-level screenshot setting, when it differs from the location's, then the person's wins. (2) Given the screen locked, when a screenshot is due, then "No screenshot: screen locked". (3) Given a file link 6 minutes old, when opened, then it fails. (4) Given a screenshot blurred with a reason, when saved, then the original is not kept and blur can't be undone. (5) Given screenshots past retention, when opened, then a note, not the image.
- **Done when:** four capture levels (person/PC → role → location → company) work; recordings save with the set length; a two-trigger overlap makes one clip.

#### M6 · Live view — 2 sessions
- **Goal:** a viewer can watch one monitored screen live, or four screenshots at once.
- **Screens:** S03 Live view.
- **Stories:** D5, D6, C14.
- **Tables and rules:** `live_view_sessions`. Cloudflare TURN; the PC is woken by an empty message and collects the command with its device key (`04-architecture.md` section 3.6). `live_start`, `live_extend`, `live_end`, `capture_now`, `record_start`.
- **Tests:** (1) Given a PC, when "View 4" is pressed, then four tiles refresh a screenshot every 2–3 seconds and a tile opens live video. (2) Given a live view running, when 4.5 minutes pass, then "Are you still watching?", ending at 5. (3) Given 25 live views open for a customer, when a 26th starts, then "25 live views are already open in your company." (4) Given video that can't connect, when it fails, then a screenshot every 2–3 seconds labelled "Screenshot only — live video unavailable". (5) Given a wake-up sent by a stranger, when the PC receives it, then it only checks in and nothing else happens. (6) Given a PC whose key was cancelled, when a live view is asked for, then it gets no command.
- **Done when:** one monitor at a time with a Screen 1 / Screen 2 switch; sound off by default with Unmute; live view is never stored; the monitoring notice (DC-3) already told the person screens may be viewed live.

#### M7 · Offline store and removal — 2 sessions
- **Goal:** a PC offline keeps its data, and removal needs approval.
- **Screens:** S16 Uninstall requests, parts of S14.
- **Stories:** B7, B9.
- **Tables and rules:** `uninstall_requests`, `sign_in_codes`. `uninstall_request`, `uninstall_approve`.
- **Tests:** (1) Given no internet, when the PC works, then up to 7 days is stored encrypted and sent when back. (2) Given the store full, when space runs out, then oldest screenshots drop first and activity is always kept. (3) Given an uninstall started, when an approver's User ID from another customer is entered, then the same generic refusal with no hint. (4) Given 5 tries in an hour, when the 6th starts, then "Too many tries from this PC. Try again in an hour. Every attempt has been reported." (5) Given a valid approver code, when entered, then uninstall runs and every attempt alerted.
- **Done when:** the uninstall window is listed and named (DC-1); each attempt alerts Super Admin and Admin.

### Group C — Console and subscriptions (after M0.3; separate plain site)

#### M8 · Console sign-in and customers — 2 sessions
- **Goal:** the Product Admin can sign in to the plain console and manage customers.
- **Screens:** console Customers, Console activity (`04-architecture.md` section 7).
- **Stories:** A1, A7.
- **Tables and rules:** `subscriptions`, `payments`, `usage_events`. `customer_create`, `payment_record`, `customer_lock`, `customer_unlock`. Three-step sign-in (email + Product ID + password, then authenticator, then emailed code); a fresh second step within 5 minutes for each action.
- **Tests:** (1) Given a customer's Super Admin email already used, when a customer is created, then "Couldn't create the customer: this email is already used." (2) Given the console address, when a customer sign-in is tried there, then it is refused. (3) Given an action without a second step in the last 5 minutes, when attempted, then a fresh step is required. (4) Given a customer locked, when their users sign in, then the lock screen.
- **Done when:** the console answers only at its own address, plain, no customer data mixed in; its accounts and log are separate.

#### M9 · Seats, lock, banners, support access, updates — 2 sessions
- **Goal:** seats, non-payment, announcements, media support access and staged updates all work.
- **Screens:** S51 Subscription, S68 Support Access, console Banners and Rollout, S78 Account locked.
- **Stories:** A6, A8, A11, J7, B8.
- **Tables and rules:** `seat_requests`, `announcements`, `support_access`, `program_versions`, `program_rollouts`. `seats_decide`, `banner_publish`, `support_access_open/close`, `rollout_start/pause`. The Subscription job.
- **Tests:** (1) Given a PC beyond paid seats, when installed, then "Waiting for seat", captures nothing, Super Admin alerted. (2) Given an unpaid invoice, when 7 days pass, then the dashboard locks; capture stops 15 days later; paying unlocks within 1 minute. (3) Given support access on for 24 hours, when the Product Admin opens media, then it works and shows in the customer's audit trail; off early, access ends at once. (4) Given a rollout, when more than 2% of updated PCs crash or go silent, then it stops and the Product Admin is alerted.
- **Done when:** a new program version goes to 5% then all after a clean day; the Usage page shows totals only (AD-08); live view is never available to the console.

### Group D — Understanding the day (after Group B's M3)

#### M10 · Productivity lists and company choices — 1–2 sessions
- **Goal:** apps and sites are marked productive, and company-wide time choices apply.
- **Screens:** S59 Productivity Profiles, S63 Company Defaults.
- **Stories:** D11, D15.
- **Tables and rules:** `productivity_groups`, `productivity_items`. `profile_save`, `company_update`.
- **Tests:** (1) Given an app in no group, when productivity is worked out, then it counts as neutral. (2) Given a team list and a company list that disagree, when that team's people are scored, then the team list wins. (3) Given "discard idle" turned on, when it is turned on, then reports change from that day forward only. (4) Given an import with a bad row, when it runs, then "Import failed on row 14: unknown group" and the rest still imports.
- **Done when:** productive % is productive ÷ (productive + neutral + unproductive); rounding choices (off/5/10/15) work.

#### M11 · Shifts and breaks — 1–2 sessions
- **Goal:** each team's shift and break policy shape the day.
- **Screens:** S73 Shifts and Breaks.
- **Stories:** D13, D14.
- **Tables and rules:** `shifts`, `break_policies`. `shift_save`, `break_save`; the Alerts job.
- **Tests:** (1) Given permitted shifts, when a person starts work, then the shift whose start is nearest the first activity is chosen and extra time shows separately. (2) Given no shift, when the day is worked out, then it runs 00:00 to 24:00. (3) Given fewer than 10 days of history, when breaks are checked, then no learned lunch window yet. (4) Given a break over the policy, when it passes, then an over-break alert in the daily digest.
- **Done when:** overnight work counts on the start date; the break policy holds a lunch limit, short breaks and a daily total.

#### M12 · Monitor home, boards and My Day — 2 sessions
- **Goal:** the overview pages read the summaries.
- **Screens:** S01 Yesterday's summary, S02 Working now, S15 One location, S41 My Day.
- **Stories:** D1, D4, D10, D8.
- **Tables and rules:** read-only over `daily_summaries`, `pcs`, `locations`, `areas`, `alerts`.
- **Tests:** (1) Given a holiday with no work, when yesterday's summary opens, then "No activity yesterday". (2) Given a location in scope but an Area not, when it opens, then only the chosen Areas show. (3) Given over 5,000 people, when the working-now board opens, then it pages by location. (4) Given an Interactive employee, when My Day opens, then first start, end, worked, idle, break and productive for today and 7 days, and never screenshots, apps or live view.
- **Done when:** pages open within 0.5 second for 95% of loads at scale; My Day is hidden when switched off for a person.

#### M13 · Screen text and printing — 1–2 sessions (needs a Windows PC)
- **Goal:** text on screenshots is searchable, and print jobs are recorded with page images.
- **Screens:** S12 Screen text, S17 Print jobs.
- **Stories:** C7, C8.
- **Tables and rules:** `screenshots.screen_text`, `print_jobs`, `print_pages`. Windows built-in OCR; `device_media_done`, `device_upload_batch`.
- **Tests:** (1) Given a screenshot with text, when the search box is used, then matching screenshots are found. (2) Given OCR that can't read a shot, when it fails, then "Screen text not available for this screenshot." (3) Given a print job, when it runs, then document name, time, printer, pages, copies, colour, app and person are kept. (4) Given a printer driver that won't allow page capture, when a job runs, then the log is kept and the image marked "Page image not available for this printer."
- **Done when:** OCR reads at least 90% of words in under 1 second on an old PC, else the PRD fallback; page images follow their own retention.

#### M14 · Device logs, location and private time — 2 sessions (needs a Windows PC)
- **Goal:** scans, USB, clipboard, network, location snapshots, failed sign-ins and private time.
- **Screens:** S18 Scans/USB/clipboard, S19 Network, S20 Location snapshots, S21 Failed Windows sign-ins.
- **Stories:** C9, C10, C11, C12, C13.
- **Tables and rules:** `scan_events`, `usb_events`, `clipboard_events`, `network_events`, `location_snapshots`, `failed_signins`, `private_time`. `device_upload_batch`.
- **Tests:** (1) Given clipboard logging off, when text is copied, then nothing is logged; on, then time, person, PC and up to 1,000 characters. (2) Given a Shared PC, when failed Windows sign-ins happen, then they are not tracked; on Personal/Multi-user, 3 in 10 minutes raises an alert. (3) Given location on, when the person first works, then a network-based snapshot, and every 4 hours until midnight; unavailable, then "Unknown". (4) Given Interactive-mode private time, when the person clicks it, then all capture pauses and never restarts on its own; over 60 minutes a day, then a manager alert.
- **Done when:** on Employee-owned PCs, machine-wide signals stay off until spike #3's report (AD-13); private time shows as Private, not idle.

### Group E — Messages, alerts and rules (after Groups B–D supply the events)

#### M15 · Messages — 2 sessions
- **Goal:** people hear what needs them, in the channel they allow.
- **Screens:** S55 Template Master, S56 One template, S66 Notifications.
- **Stories:** E5.
- **Tables and rules:** `notifications`, `notification_settings`, `message_templates`, `push_subscriptions`, `message_log` (no message text). `notification_save`, `template_message_save/reset`, `channel_switch`, `push_allow/remove`.
- **Tests:** (1) Given browser push allowed, when a task is assigned, then one push and one in-app message. (2) Given no email address, when a message is due, then in-app only. (3) Given an unknown placeholder, when a template is saved, then refused and the placeholder named. (4) Given a Background-mode person, when a monitoring email would go to them, then it does not. (5) Given a failed email, when its one retry also fails, then the delivery log shows the reason.
- **Done when:** every event in `03-screens.md` section 10.2 is connected; at 80% of the daily email limit alerts and digests are held but a sign-in code still goes out (`04-architecture.md` section 6.1); security and code emails can't be switched off; the daily digest goes at 18:00 and the manager summary at 08:00, in the recipient's home-location time zone; SMS is built but off; no email reaches a real person outside Demo Exports during the build.

#### M16 · Alerts, disputes and approvals — 2 sessions
- **Goal:** alerts are raised, grouped, silenced, disputed and approved.
- **Screens:** S04 Alerts, S72 Alert Rules, S42 My alerts and disputes, parts of S54 (approvers).
- **Stories:** E2, E9, E6.
- **Tables and rules:** `alert_rules`, `alerts`, `alert_silences`, `alert_disputes`. `alert_rule_save`, `alert_review`, `alerts_silence_today/undo`, `dispute_open/decide`. The Alerts job.
- **Tests:** (1) Given the same alert repeating, when it fires, then it is grouped, one per 10 minutes. (2) Given "Silence alerts for today" for a location, when pressed, then late, missing and long-idle alerts stop until midnight, with Undo. (3) Given an Interactive employee, when a rule fires, then a pop-up warning and, on return from idle, a prompt asking what they were doing. (4) Given a Background employee, when a rule fires, then none of that appears.
- **Done when:** the alert types in `03-screens.md` section 16 fire to the right roles, instant or in the digest; disputes go to the reporting manager, who accepts or rejects.

#### M17 · Rules — 2 sessions
- **Goal:** an Admin builds a rule that captures or notifies.
- **Screens:** S70 Rules, S71 Rule editor.
- **Stories:** E1.
- **Tables and rules:** `rules`, `scope_sets` (shared picker), `email_recipients`. `rule_save`, `rule_toggle`, `rule_delete`.
- **Tests:** (1) Given a new rule, when saved, then active on PCs within 1 minute, and offline PCs get it when they reconnect. (2) Given Background mode, when a rule has "notify the employee" or "warn", then those are skipped silently. (3) Given an outside email address added to a rule, when saved, then it is written to the audit trail, and the message carries a link only, never a screenshot or screen text (AD-19). (4) Given a rule past its end date, when it is shown, then Expired, kept for audit.
- **Done when:** the 12 rule types work; actions can mix capture with email/push/SMS to the reporting manager, chosen users or typed addresses (AD-18); recipients are a user or an outside address, each only once.

#### M18 · Blocking and alerting on sites — 1–2 sessions (needs a Windows PC)
- **Goal:** a site rule can **block** a site or **allow and alert** it, and it always notifies chosen people at once.
- **Screens:** rule actions on S70/S71; the blocked-site page.
- **Stories:** E3.
- **Tables and rules:** `rules`, `alerts`, `email_recipients`. `rule_save`. Each site rule picks Block or Allow-and-alert, plus who to notify (reporting manager, chosen users, chosen role, or a typed address) and the channel (push and/or email), fired the moment the site is opened.
- **Tests:** (1) Given a **Block** rule in Interactive mode, when the site is opened, then a page says it is blocked by company policy and names DayDesk (DC-6), and the chosen people are notified. (2) Given a **Block** rule in Quiet mode, when the site is opened, then the site doesn't open, no pop-up appears, and the chosen people are notified. (3) Given an **Allow-and-alert** rule, when the site is opened, then the site opens normally, nothing shows on the PC, and a push and/or email reaches the chosen people at once. (4) Given a site that can't be blocked, when it is opened, then an instant alert instead. (5) Given a different browser or VPN, when the app is used, then an alert on the app name.
- **Done when:** a site rule works per team; Block and Allow-and-alert are both options; where a block isn't technically possible, it falls back to Allow-and-alert; the notification names the person, site, PC and time and links to DayDesk, never a screenshot (AD-19).

#### M19 · Patterns and risk — 2 sessions (after M3, M4)
- **Goal:** fake-activity, possible-other-user and risk flags, for a person to review.
- **Screens:** S07 Anomalies and risk.
- **Stories:** D17, D18, D19.
- **Tables and rules:** `anomaly_flags`, `risk_scores`, `alerts`. The Patterns job (after day close).
- **Tests:** (1) Given the same gap between inputs within 0.2 second for 30 minutes with no key presses, when it happens, then a suspicious-input flag. (2) Given fewer than 30 days of history, when habits are compared, then no "possible other user" alert; a Shared PC never raises one. (3) Given typing or click rate over 1.75× or under 0.5× the 30-day usual for 30 minutes, when it happens, then a "possible other user" alert. (4) Given the risk score, when shown, then only to roles with the right, and nothing is deducted from anyone's hours automatically.
- **Done when:** the risk score uses the weights in `04-architecture.md` section 22; flags are review-only.

### Group F — Work (after the foundation; independent of Groups B–E)

#### M20 · Projects, boards and tasks — 2 sessions
- **Goal:** a Manager creates a project and fills it with tasks.
- **Screens:** S24 Projects, S25 One project (list), S26 All tasks (list), S27 One task.
- **Stories:** F1, F2, F3, F4.
- **Tables and rules:** `projects`, `boards`, `tasks`, `task_types`, `task_comments`, `task_watchers`, `task_files`, `task_labels`, `task_history`. Files via a ~5-minute link.
- **Tests:** (1) Given project P004 with 18 tasks, when one is added, then P004-TSK-019; a standalone task has no project part. (2) Given two people adding a task the same second, when both save, then different IDs. (3) Given a 26 MB file, when attached, then "File too large. Maximum 25 MB." (4) Given a person who can't see a task, when a comment tries to mention them, then they aren't offered. (5) Given an Employee, when they open a project outside their work by address, then S79.
- **Done when:** sub-projects under parents, subtasks under tasks; a comment @mention notifies; history shows who, when, old and new; codes never reused.

#### M21 · Views, dashboard, task header and search — 2 sessions
- **Goal:** the same work is seen the way each person wants, with Start/Complete on a task.
- **Screens:** S22 Work dashboard, S25/S26 (board, table, Gantt), S23 My Work, S44 Search.
- **Stories:** F5, F14, F15.
- **Tables and rules:** `saved_views`. A saved view belongs to its maker.
- **Tests:** (1) Given a card dragged to Done, when another person refreshes, then Done. (2) Given a View Only person, when they drag a card, then nothing changes. (3) Given 10 visible projects with 3 overdue, when the dashboard opens, then 10 and 3. (4) Given a search for a task the person can't see, when it runs, then no result hints it exists.
- **Done when:** list, board, table and Gantt show the same tasks for a filter; task alerts arrive as browser notifications if allowed, else in-app; Gantt scrolls in its own box.

#### M22 · Templates, recurring, fields, archive — 2 sessions
- **Goal:** repeated work is set up once; old work moves aside; tasks fit the company.
- **Screens:** S28 Recurring, S60 Templates, S61 Fields, S36 Org chart and archive.
- **Stories:** F6, F7, F8, F13.
- **Tables and rules:** `templates`, `recurrences`, `checklists`, `custom_fields`, `custom_values`, `skills`, `task_dependencies`.
- **Tests:** (1) Given a project from a template, when the template later changes, then the project doesn't. (2) Given a monthly task on day 1, when the job runs twice that day, then one copy. (3) Given "Every 7 days after completion", when completed on 10 Apr 2027, then the next copy is 17 Apr 2027. (4) Given task A blocked by B, when B is set blocked by A, then "This would make the task depend on itself." (5) Given a project with logged time, when deleted, then "This project has logged time. Archive it instead."
- **Done when:** the four neutral starter boards exist; copies are made at 00:05 in the location's time zone; Task, Subtask and Milestone types can't be deleted; the org chart follows the reporting manager.

#### M23 · Task timer — 2 sessions (riskiest in Work)
- **Goal:** one task is timed at a time, and the time is right.
- **Screens:** S23 My Work (running bar), S27 (Start/Complete).
- **Stories:** G1, G8, G9.
- **Tables and rules:** `timer_entries`, `timer_segments`. One running or paused timer per person, enforced by the database.
- **Tests:** (1) Given a timer on task 1, when Start is pressed on task 2, then 1 stops and 2 runs. (2) Given Start in two tabs at once, when both arrive, then only one runs. (3) Given 20 running, 10 paused, 15 running, when stopped, then 35 minutes. (4) Given 10 hours running, when the limit passes, then it stops and "Your timer on P004-TSK-019 stopped automatically after 10 hours." (5) Given "pause when idle" on for a task, when the person is idle, then the timer pauses; off, then it runs to the safety stop.
- **Done when:** times use the server clock; a closed browser doesn't stop the timer; a timer crossing midnight splits correctly; the pause-when-idle default overrides per project then per task.

#### M24 · Task vs activity check — 2 sessions (needs Group B's activity)
- **Goal:** apps used during a task timer are checked against what's expected.
- **Screens:** S32 Task vs activity, expected-apps panels on S25/S27.
- **Stories:** G2, G3, G4, G7.
- **Tables and rules:** `expected_apps`, `task_checks`. `check_accept_once`, `check_add_to_list`, `user_set_check`. The Task-check job.
- **Tests:** (1) Given an app on the task's expected list, when checked, then fine; on an allowed list but not expected, then off-task after 10 minutes; on no allowed list, then after 2 minutes. (2) Given "accept once", when pressed, then only that flag clears. (3) Given "add to expected list", when pressed, then it also stops next time. (4) Given a person with no PC or the check off, when checked, then no flags, and the check is automatically off for Work-only people.
- **Done when:** private time inside a timer shows as Private, not off-task; employee-owned PCs count the work account only; the employee never sees these flags.

#### M25 · Estimates, untagged time, timesheets, daily report — 2 sessions
- **Goal:** time is reconciled, confirmed and approved.
- **Screens:** S33 Estimated vs actual, S31 Untagged time, S29 Timesheets, S30 Daily report.
- **Stories:** G5, G6, F11, F12.
- **Tables and rules:** `timesheets`, `timesheet_lines`, `self_reports`. `untagged_confirm`, `timesheet_submit`, `timesheet_decide`, `self_report_save`.
- **Tests:** (1) Given a 10-hour estimate, when 11 hours pass, then the reporting manager is told once; no estimate, then "No estimate" and nobody told. (2) Given untagged worked time, when over half of its apps match a task, then that task is suggested; no good match, then none. (3) Given two working days with nothing, when the week is submitted, then "Couldn't submit. 2 days have no entries." (4) Given an approver on leave, when someone else in that role approves, then it works and the audit names them. (5) Given a Background-mode person, when the timesheet opens, then task timers and typed time only, Untagged hidden (P8).
- **Done when:** the daily report link hides when both reports are off; a returned timesheet shows the approver's note; the download matches the screen.

#### M26 · Clients, rates and budgets — 2 sessions
- **Goal:** billable hours have a client, a price and a budget.
- **Screens:** S34 Clients, S62 Rates, S35 Budgets.
- **Stories:** H1, H2, H3.
- **Tables and rules:** `clients`, `rates`, `exchange_rates`, `budgets`. `client_save`, `rate_save`, `exchange_rate_save`, `budget_save`.
- **Tests:** (1) Given a person rate and a project rate, when an hour is priced, then the person rate. (2) Given a rate that changed on 1 Apr 2027, when an hour on 31 Mar is priced later, then the old rate. (3) Given a client with projects, when deleted, then "This client has projects. Archive it instead." (4) Given a 100-hour budget, when 100 hours are used, then the over-budget alert once. (5) Given a Manager viewing a money budget, when it loads, then the hourly rates are never sent.
- **Done when:** the order is person, role, project, client; exchange rates are typed by hand with history; money is stored exactly.

### Group G — Reports, data and phone (after the data exists)

#### M27 · Targets, reports and scorecard — 2 sessions
- **Goal:** targets and standard reports, viewable and downloadable.
- **Screens:** S08 Targets, S37 Standard reports, S38 One report, S40 Weekly scorecard.
- **Stories:** D12, I1, I3.
- **Tables and rules:** `targets`; read-only over summaries and tasks. `target_save`, `report_run`.
- **Tests:** (1) Given no target set, when a report opens, then that column is hidden. (2) Given a report over 100,000 rows, when run, then "This report is large. We'll email it to you." (3) Given a filter by person, team, location, Area, project, task and date, when applied, then the report matches. (4) Given Excel and PDF, when downloaded, then both match the screen.
- **Done when:** monthly task-completion targets give an on-time / late / missed report; big reports run as background jobs.

#### M28 · Scheduled emails, import, export, retention — 2 sessions
- **Goal:** reports go out on a schedule, data comes in and goes out, and old data is deleted.
- **Screens:** S39 Scheduled emails, S46 Import, S49 Export all data, S65 Data Retention.
- **Stories:** I2, A4, A10, J5.
- **Tables and rules:** `report_schedules`, `import_jobs`, `export_jobs`, `retention_settings`. `schedule_save/remove`, `import_preview/commit`, `export_start`, `retention_set`. The Retention job.
- **Tests:** (1) Given a scheduled report to an outside address, when saved, then a warning shows and the send is written to the audit trail. (2) Given an import with 12 bad rows of 100, when previewed, then "12 rows have problems. Fix them and upload again, or import only the 88 good rows." (3) Given "Export all data", when run, then a background job and an email with a 24-hour link, reports as Excel with Screenshots and Recordings folders. (4) Given retention shortened, when saved, then "This will delete 14 months of screenshots tonight. Type DELETE to confirm." (5) Given the nightly job, when it runs, then the file is deleted first, then the row.
- **Done when:** a recipient who leaves is removed from a schedule; the audit trail is never auto-deleted (AD-10); a cancelled customer's data goes after 90 days, audit and payments kept.

#### M29 · Phone and picture sweep — 1–2 sessions
- **Goal:** every screen works on a phone and matches the prototype.
- **Screens:** all, at 360, 768 and 1,280 px.
- **Stories:** J9.
- **Tables and rules:** none.
- **Tests:** (1) Given a 360-px phone, when any screen opens, then it doesn't scroll sideways. (2) Given a table under 640 px, when opened, then each row is a card. (3) Given live view, screenshots and recordings on a phone, when opened, then they stack as one list (AD-20, replaces PRD J9). (4) Given every button, when measured, then at least 44 × 44 px.
- **Done when:** the whole product passes the picture test again; no button, link or menu item leads nowhere.

### Group H — Hardening and the connector (last)

#### M30 · Security hardening, speed and restore drill — 2 sessions
- **Goal:** find the weak points before a real customer does. VAPT means testing by attacking it.
- **Screens:** none new.
- **Stories:** none.
- **Tables and rules:** every one re-checked.
- **Tests:** (1) Given every address and checked function, when each role of customer B tries it on customer A, then nothing is returned or changed. (2) Given a comment, file name, task name or screen text holding a script, when shown, then it appears as plain text. (3) Given millions of activity rows, when the main pages load, then 95% within 0.5 second. (4) Given a daily backup, when restored into a temporary project, then the counts match and that project is deleted the same day (A-3). (5) Given sign-in, reset and invitation pages, when tried too many times, then they slow and refuse.
- **Done when:** no high or medium finding is open; known-weakness checks on outside packages pass; the Sentry auto-fix pipeline and the rollback steps were run once; PITR is switched on before any pilot data (AD-07).

#### M31 · AI connector (MCP) — 1–2 sessions
- **Goal:** a user can connect their own AI assistant, if their role allows, fully audited.
- **Screens:** S67 AI Connector (MCP).
- **Stories:** J8.
- **Tables and rules:** `ai_connections`, `ai_activity`, `roles`. `role_save`.
- **Tests:** (1) Given a role without the AI right, when a user opens the connector page, then it is off for them. (2) Given a connected assistant, when it reads data, then every read is written to `ai_activity`. (3) Given a user's own switch off, when set, then their assistant can't connect. (4) Given the connector, when it asks for data, then the same four security checks apply as to a person.
- **Done when:** it is off for every role but Super Admin to start; it is the first thing to drop if time is short before the pilot; the address follows the standard's `<product domain>/connect-ai`.

---

## 5. What the owner can click when each milestone is done

| Milestone | What I can click |
|---|---|
| M0.1 | The live address opens a blank page |
| M0.2 | The menu and frame |
| M0.3 | The audit trail with sample data |
| M0.4 | Accept an invitation, sign in, reset a password |
| M0.5 | Set up two-factor, see my devices, hand over Super Admin |
| M0.6 | Add locations, areas, teams, roles; rename words |
| M0.7 | Add, edit and deactivate people; the set-up checklist |
| M1 | A PC appears in the list, listed by name in Windows too |
| M2 | Set a PC's use, owner and person; see the monitoring notice |
| M3 | A person's worked hours, idle, apps and websites |
| M4 | Typing speed and click rate; a manager's own view |
| M5 | Screenshots, day replay, a recording, a blurred shot |
| M6 | Watch one screen live; four at once |
| M7 | A PC's offline store; request an uninstall |
| M8 | The console: sign in, see customers |
| M9 | Seats, lock, a banner, support access, a staged update |
| M10 | Mark apps productive; discard idle |
| M11 | Set a shift and a break policy |
| M12 | Yesterday's summary, working-now board, My Day |
| M13 | Search screen text; a print job with a page image |
| M14 | USB, clipboard, network, location, failed sign-ins, private time |
| M15 | Get a message; edit its wording |
| M16 | Alerts, silence for today, a dispute, an approval |
| M17 | Build a rule that captures and notifies |
| M18 | A blocked site page |
| M19 | Anomaly flags and a risk score |
| M20 | A project, a board, tasks, a task page |
| M21 | List, board, table, Gantt; the dashboard; search |
| M22 | A project from a template; a recurring task; own fields; archive |
| M23 | Start, pause and stop a task timer |
| M24 | The task-vs-activity check |
| M25 | Estimates, untagged time, a timesheet, a daily report |
| M26 | A client, rates, a budget |
| M27 | Targets, a standard report, the scorecard |
| M28 | A scheduled email, an import, a full export, retention |
| M29 | All of it on a phone |
| M30 | Nothing new; the security and restore results |
| M31 | Connect an AI assistant and see its activity logged |

---

## 6. After the build

1. **Alpha Testing (SIT):** Grokbot goes through every journey inside Demo Exports Private Limited, before any pilot data. Findings fixed and retested.
2. **The owner's own test:** he clicks through section 5 on his computer, his phone and his Windows PCs.
3. **Beta/UAT Pilot:** PITR on first (M30), then the pilot client's data goes in. From then, any change that rewrites or removes real data is a hard stop (AD-15).
4. **Go-Live:** a hard stop; waits for the owner.
5. **Maintenance Support & Growth (AMC):** the code-signing certificate is bought before the first paying customer after the pilot; SMS is turned on once a provider and DLT templates are set (A-5).

---

## 7. Proof the plan is complete

- **All 98 version-1 stories** are placed once, across M0.4 to M31. The build runs a script that lists every story in `04-architecture.md` section 24 and fails if one is missing or placed twice.
- **Every screen S01–S79 and X1–X13** is placed, by the story that owns it; the script checks the screen list in `03-screens.md` section 7.1.
- Two early allowances let foundation milestones finish without placeholders: an app in no productivity group is neutral, and a PC with no shift runs 00:00–24:00.

---

## 8. Risks

| Risk | Impact | Plan |
|---|---|---|
| One database, no staging (owner's decision, AD-05) | A wrong change reaches live data | Fake data only until the pilot; every change tested on the temporary copy; data-removing changes split (add, move, remove) |
| No person reviews the code (owner's decision, AD-14) | A mistake could go live unseen | A test for every PRD line; a fresh Claude review per milestone; M30 before any real customer |
| The Windows program needs the owner's PCs on | Windows milestones wait | Website milestones carry on; queue the Windows tests |
| Unproven Windows abilities (full web address, page images, blocking, failed sign-ins) | A feature may not work as written | Each gets a short trial first; the PRD fallback if it fails three ways |
| The build pauses on a blocked action or a monthly limit | Work waits | Section 3; settle accounts, plans and keys before day one |
| Unsigned program until the first paying customer | Windows warnings; some IT may refuse it | DC-4: visible and allow-listed, not hidden; certificate before the first paying customer |

**Spend above ₹50,000 a year:** PITR, about ₹1.02 lakh a year, already recorded in `04-architecture.md` section 12. It protects the pilot's data. An external VAPT reviewer's quote (M30) and the code-signing certificate come later; bring each here before paying.

---

## 9. Open questions

| # | Question | Recommended | Blocks build | Who answers |
|---|---|---|---|---|
| Q-3 | Is daydesk.in owned? | **Closed: bought, 22 Dec 2026.** Still point its records at Vercel and Zoho CPaaS (section 3, task 1) | No | The owner |
| DC-a | Exact words of the monitoring notice and the data-protection notice (DC-3, DC-5) | Claude drafts neutral wording; the owner edits | No | The owner |
| A-1 | Spike #3 report: which signals can be limited to one Windows account | Whole-PC signals stay off on BYOD until read | No | The owner |
| A-5 | SMS provider and cost | SMS stays off | No | The owner + Studio |

The build uses the recommended answers if these aren't given, except Q-3.

---

## 10. Standard check (v8.1)

| Rule | Status |
|---|---|
| §1.2 Secrets [NN] | Met: names only, `04-architecture.md` section 8 |
| §5.6 Super Admin handover [NN] | Met: M0.5 |
| §6.6, §6.7 Server checks and row security [NN] | Met: M0.3 and every milestone's done list |
| §7.3 Unique IDs [NN] | Met: M0.4, M0.7 |
| §10.1 Audit add only [NN] | Met: M0.3 |
| §13.1, §13.2 Speed [NN] | Met: M12, M30 |
| §16 Industry neutrality [NN] | Met: neutral types and boards; no industry-specific items |
| §24 Console contents [NN] | Owner-approved Usage-page exception (AD-08) |
| [NN] conflicts | None open |
| [DEFAULT] overrides | §2.5 wizard → checklist (A2). §4.1 files, §14/§21 demo data, §19.1 one database: in 05-decisions.md. **New: the disclosure changes DC-1 to DC-7 set aside the earlier hidden-mode and no-notice choices; record them in 05-decisions.md and the PRD in their threads.** |

---

## 11. Text that starts the build

The owner pastes this into the new Claude Code project after he approves this plan and finishes section 3.

> Build DayDesk from the documents in `docs/`. Start with `docs/06-build-plan.md` and follow it from M0.1 to M31 in the groups it sets out; the website and Windows groups can run together after the foundation. When documents disagree, use `docs/04-architecture.md` section 15.1, and treat section 1 of the build plan (the disclosure changes DC-1 to DC-7) as winning over the older hidden-mode wording in the PRD. When something isn't written down, use section 15.2 and log the choice in `docs/decision-log.md`.
>
> DayDesk is a **disclosed** monitoring product. The Windows program is always listed in the installed-programs list under its real name, a one-time notice tells the person the PC is monitored and what is captured, and the program never tries to hide from the person or get past antivirus. Never build a hidden, undetectable or consent-free mode.
>
> Copy the look from the frozen prototype (version 1797927072-f0de). Never mention the company that owns DayDesk. Use made-up data only, inside Demo Exports Private Limited.
>
> For each milestone: write its tests first, build it, get a fresh Claude review, fix the findings, update `docs/progress.md`, and merge only when every check passes. Never skip or weaken a test.
>
> Database changes reach production by one route only: Supabase's own GitHub connection ("Deploy to production") applies the files in `supabase/migrations` when a pull request merges into `main`. Never add a second job that applies them, and never apply them by hand. Test every change on GitHub's temporary database before the merge. Once M0.1's checks exist, confirm that `main` is protected with those checks required; don't make "Supabase Preview" a required check. Once the pilot's data is in, get the owner's yes before merging any change that rewrites or removes data.
>
> **Standing approval from the owner (his order of 22 Dec 2026, 1:52 PM IST):** in the `daydesk` repository, Claude merges its own pull requests into `main` without his review once every required check has passed, including pull requests with files in `supabase/migrations`. Each merge releases the website to production on Vercel (project `daydesk`) and applies the database change to production on Supabase (project `daydesk`). This doesn't cover the four hard stops, merging with a failed or skipped check, or any other repository or project.
>
> Stop and wait for the owner only for the four hard stops in `docs/04-architecture.md` section 15.4. If an action is blocked, say what it is and carry on with other work that doesn't need it.

---

## 12. New terms taught

| Term | Meaning |
|---|---|
| Milestone | A finished, clickable slice of the product |
| Pull request | A proposed change, checked before it joins the product |
| Disclosed monitoring | Monitoring the person can see is running and was told about |
| VAPT | Security testing by attacking the product to find holes |
| PITR | Point-in-time recovery: restore the database to any recent minute |
