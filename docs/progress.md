# Progress

The order and the tests for each milestone are in 06-build-plan.md.

| Milestone | State | Notes |
|---|---|---|
| Import of documents and prototype | Done | |
| M0.1 Project set-up and first release | Done | A planted failing test and a made-up key turned the checks red. |
| M0.2 Look and frame | Done | The rail, menu, top bar, banner, table, pop-up, notifications panel and the four states are within 2% of the prototype at 1,280 px, light and dark; the table also on a phone. |
| M0.3 Customers kept apart | Done | Every table is tested with customer A against customer B. Demo Exports is in place with the prototype's made-up people. |
| M0.4 Sign-in | Done | Sign in, forgot password, emailed codes, invitations, first-time password, session ended, and the Account part of My profile. The screens are within 2% of the prototype at 1,280 px, light and dark. |
| M0.5 Two-factor and safety | Done | Authenticator app, emailed codes and backup codes, remembered computers, two-factor for each role, automatic sign-out, signed-in devices and handing Super Admin over. Authenticator secrets are encrypted. My profile, Security and Sign-in and the hand-over page are within 2% of the prototype at 1,280 px, light and dark. |
| M0.6 Places, teams, roles, words | Done | Settings, Organisation Profile, Location Master, Role Master, Terminology Master and Teams. A company's own words show on every screen, and a test finds a screen that writes DayDesk's word instead. The pages are compared with the prototype at 1,280 px, light and dark |
| M0.7 Users, viewing scope, checklist, audit trail | Done | User Master with the scope picker, the set-up checklist and the Audit Trail. The scope picker takes places, teams and people, leaves people out, and says whom it covers before saving. A User ID never changes, and people who left keep their history. The pages are compared with the prototype at 1,280 px and on a phone, light and dark |
| M1 The program joins and stays alive | Built, waiting for the tests on a real PC | The Windows program, its tables, its checked functions and its addresses on the site are built. An install trial on Windows 10 passed, against a stand-in server. All PCs (S13) and One PC's health (S14) are within 2% of the prototype at 1,280 px, light and dark. What only a real PC can prove is listed below. |
| M2 PC set-up, people and the notice | Built, waiting for the tests on a real PC | Who uses each PC and when, Windows accounts, hardware, and the record of who confirmed the notice. All PCs and One PC show them, and an Admin sets PCs up there. The Windows program shows the monitoring notice once in each Windows account, with the company's own name, and reports accounts and hardware. A trial on GitHub's Windows machine installs the real program, confirms the notice in a real window and passes, against a stand-in server. What only a real PC can prove is listed below. |
| M3 Activity: worked, idle, apps and sites | Built, waiting for the tests on a real PC | Minutes, apps and websites, productivity lists and the daily summaries, tested with made-up device data. People (S05) and One person's day (S06) are within 2% of the prototype at 1,280 px, light and dark. Test 2 (overnight work counts on the day its shift started) waits for shifts in M11; until then a day runs from midnight to midnight, as 06-build-plan.md section 7 allows. The Windows program sends minutes, apps and the addresses of Chrome, Edge and Firefox, also from private windows but without a title, and keeps them encrypted while there is no internet. A trial with the three real browsers passes. What only a real PC can prove is listed below. |
| M4 Typing, clicks and the manager view | Built, waiting for the tests on a real PC | Typing and mouse (S09) compares people over a period, from the daily summaries, and is within 2% of the prototype at 1,280 px, light and dark. The plan's four tests pass with made-up device data. The Windows program counts keys and clicks and never keeps which keys: on GitHub's Windows machine 1,000 typed keys and 25 clicks arrive as 1,000 and 25. What only a real PC can prove is listed below. |
| M5 Screenshots and recordings | Unfinished: the site's part is built, the Windows program's part is not | Capture Settings (S69) at its four levels, Screenshots (S10) with the day replay, whole pictures and blur, and Recordings (S11) with a player, within 2% of the prototype at 1,280 px, light and dark. A made-up PC sends pictures and a clip through the real addresses to a stand-in for the file store. Tests 1 to 5 pass there, and two triggers at once make one clip. Rules that record come with M13. |
| M6 Live view | Unfinished: the site's part is built, the Windows program's part is not | Live view (S03) with the wall, real video of one PC, "Watch 4 at once", the question at 4:30, fresh screenshots when video can't connect, and the Screenshot and Record buttons, within 2% of the prototype at 1,280 px, light and dark. In the tests a browser page plays the PC and sends real video (WebRTC). Tests 1 to 4 and 6 pass there. Test 5 (a wake-up sent by a stranger) is half proven: the site sends nothing in it, and what the program does with one waits for the program. |
| M7 Offline store and removal | Unfinished: the site's part is built, the Windows program's part is not | Uninstall requests (S16) with the approver's code by email, the alert, bell and email for every try, the command to the PC, and the PC's goodbye, within 2% of the prototype at 1,280 px, light and dark. One PC shows how much of its 7 days a PC keeps. Tests 3 to 5 pass with a made-up PC. Tests 1 and 2 (what the PC keeps without internet) are the program's, and wait for a real PC. |
| M8 Console sign-in and customers | Done | The console opens at its own address only: sign-in in three steps, set-up of a Product Admin, customers, plans, renewals, invoices and payments, prices, usage, activity and backup codes. Changes ask for the second step again. A customer can be locked, and its people then see the locked page (S78), which is within 2% of the prototype at 1,280 px, light and dark. All of it is tested with a made-up Product Admin. |
| M9 Seats, lock, banners, support access, updates | Done | Seat requests from Subscription (S51), All PCs and One PC, answered in the console. A PC beyond the paid seats waits and records nothing. Reminders for an unpaid invoice, the lock after 7 days and the end of recording 15 days later run by themselves. Banners, support access for 24 hours (S68) and staged updates are built, with their console pages. The screens are within 2% of the prototype at 1,280 px, light and dark; on a phone each part without a button is. The Windows program doesn't install updates yet, and support can't open screenshots or recordings yet: the console's page says so. |
| M10 Productivity lists and company choices | Done | Productivity Profiles (S59) with the company's list, a list for each team that wants one, and import from Excel or CSV; Company Defaults (S63) with idle time, rounding, what managers see and the Private time limit. A changed list judges every day that is shown again, the newest first. Discarding idle time and rounding hold from the day they are chosen. Both pages are within 2% of the prototype at 1,280 px, light and dark. The clipboard and location switches came with M14 |
| M11 Shifts and breaks | Done | Shifts and Breaks (S73): shifts for each team and one break policy for the company. A day follows the permitted shift that starts nearest its first activity, overnight work counts on the day it began, and what lies outside the shift is told apart. Lunch is learned for each place from 30 days of away time. A day with too much break gives the reporting manager one alert, kept for the daily digest. The plan's tests pass, with the edges between days among them. The page is within 2% of the prototype at 1,280 px, light and dark. The digest email itself comes with the notifications milestone and the email keys |
| M12 Monitor home, boards and My Day | Done | Yesterday's summary (S01), which is the first page of everyone who monitors, Working now (S02), the pages of a location and of an area (S15) with their menu, and My Day (S41) for people in Interactive mode. The board looks for news each minute, and keeps what it had while the connection is away. A manager sees their teams and scope only, tested. For 10,000 people each page answers within half a second. The pages are within 2% of the prototype at 1,280 px, light and dark, and hold on a phone. The summary shows yesterday's open flags of the task-vs-activity check. Download comes with reports (M27) |
| M13 Screen text and printing | Unfinished: the site's part is built, the Windows program's part is not | Screen text (S12) finds words on screenshots and recordings within half a second among 30,000 of them, and never looks longer than 2 seconds, opens the picture or the clip and marks the words in its text. Screenshots has a button for the text of one picture. Print jobs (S17) lists each job with its details, and shows the page images to those with the right. A made-up PC sends text, print jobs and page images through the real addresses. The pages are within 2% of the prototype at 1,280 px, light and dark, and hold on a phone. What the program has to send is in docs/device-messages.md |
| M14 Device logs, location and Private time | Unfinished: the site's part is built, the Windows program's part is not | Scans, USB and clipboard (S18), Network (S19), Location snapshots (S20) and Failed Windows sign-ins (S21), the two company switches, today's network and the latest entries on One PC, and the limit of Private time on a person's day. Three failed sign-ins within 10 minutes give an alert, and so does a day with too much Private time. The plan's tests pass with a made-up PC; that nothing is captured during Private time is the program's part. The pages are within 2% of the prototype at 1,280 px, light and dark, and hold on a phone. What the program has to send is in docs/device-messages.md |
| M20 Projects, boards, tasks | Done | Projects, One project, All tasks and One task, with subtasks, comments, @mentions, attachments up to 25 MB, history and the bell. Two people adding tasks at the same moment get different IDs, and nobody outside a project sees it, both tested. The pages match the prototype at 1,280 px, light and dark. Attachments on the live site wait for one setting of the file store, listed below. |
| M21 Views, dashboard, My Work, search | Done | All tasks and One project as List, Board, Table and Gantt, with the same tasks for the same filter, moving a card by dragging or by a menu, and saved views. The Work dashboard, My Work with watched and favourite tasks, and Search count and show only what the person can see, tested. New tasks and mentions arrive as browser notifications where a person allows them, else in the bell. The pages match the prototype within 2% at 1,280 px, light and dark, and work at 360 px. |
| M22 Templates, recurring, fields, archive | Done | Templates with four neutral starter ones, an editor, a project from a template and a template from a project. Recurring tasks, copied at 00:05 on the clock of the assignee's location, once however often the job runs. Checklists, "Blocked by" without circles, own fields, types and skills, feedback, the org chart, and the archive with Restore. A project with logged time can't be deleted. The plan's five tests pass. The pages match the prototype within 2% at 1,280 px, light and dark, and work at 360 px. |
| M23 Task timer | Done | One timer per person, kept by the database: Start on a second task stops the first, also from two tabs at once. The running bar on every page of Work and its time in the top bar, Pause, Resume and Stop, the time on each task with its estimate, today's times on My Work, and correcting someone's time with a reason. A timer goes on without a browser, pauses while the PC is idle if the task, the project or the company says so, and stops by itself after 10 hours. Time across midnight is on both days. The plan's five tests pass. The pages match the prototype within 2% in light and dark, and work at 360 px. Company Defaults has the panel "Task timers" since M24. |
| M24 Task vs activity | Done | Each task timer is compared with what the person's PC sent. An app that is allowed but not expected gives a flag after 10 minutes, one on no allowed list after 2, and an expected one none. Expected lists stand on One project and One task, limits can differ per team, person or task, and Company Defaults has the company's own. Task vs activity (S32) shows a day, with Accept once, Add to expected list, Edit time with reason and a CSV download; a task shows its flags on the Time tab. Private time shows as Private. The check is off for people without a PC of their own, and nobody reads what it says about themselves. The plan's tests pass with a made-up PC. The pages match the prototype within 2% at 1,280 px, light and dark, and work at 360 px. **Not here yet:** the warning on the PC itself is the Windows program's part. |
| M25 Estimates, untagged time, timesheets, daily report | Done | Estimated vs actual (S33) shows each task and project against its estimate, and the reporting manager is told once when a task passes it by 10%. Untagged time (S31) shows worked time without a timer, with the task it most likely belongs to; one click makes it time on that task. Timesheets (S29) fill themselves from PC time and timers, or from timers and typed time for people in Background mode; the person confirms and sends the week, and the approver of their role approves it or gives it back with a reason. Daily report (S30) with its two switches on Company Defaults, which finishes that page of M10. The bell tells about estimates and timesheets. The plan's tests pass with a made-up PC. The pages match the prototype within 2% at 1,280 px, light and dark, and work at 360 px. **Not here yet:** the percentage for estimates is fixed at 10 until the alert settings exist (M15). |
| M26 Clients, rates and budgets | Done | Clients (S34) with add, edit, archive and restore; a client with projects can only be archived. Rates and Currencies (S62) with rates for a person, role, project or client and their first day, and exchange rates typed by hand with their history. Budgets (S35) with hours or money, how much is used, and the hours of six weeks; the same on each project's page, where a budget is set. An hour is priced by the most specific rate of its own day: person, role, project, client. Money is stored and added exactly. When a budget is used up the bell says so once. Managers see hours and budgets of their teams' projects, and the server never sends them a rate, an amount used, or that the money is used up. With 1,000 people and 63,000 timers Budgets answers in 0.7 seconds. The pages match the prototype within 2% at 1,280 px, light and dark, and work at 360 px. **Not here yet:** the over-budget alert shows in the bell only, until the alerts pages exist (M15), and by email once the email keys do |

## Stand-ins

Outside services or keys that are missing. Each is built and tested against a stand-in until the real one exists (04-architecture.md section 15.3).

| Missing | Stand-in | Needed for |
|---|---|---|
| `ZOHO_CPAAS_EMAIL_KEY`, `EMAIL_API_URL`, `EMAIL_FROM` | The tests send to a stand-in. On the live site no code arrives until these exist | M0.4: invitations and codes. M0.5: emailed second steps and hand-over codes. Until then a second step needs an authenticator app |
| The same email keys, for the console | The tests send the console's code to a stand-in. On the live site its last sign-in step can't be passed until the keys exist, and nothing takes its place | M8: signing in to the console |
| The same email keys, for seats, invoices and updates | The tests send to a stand-in. On the live site these emails wait. One that is 2 days old by the time the keys exist is dropped | M9: seat requests, invoice reminders, the lock and stopped updates |
| The part of the Windows program that gets and installs an update | Tests answer as PCs would. The agreed message is in device-messages.md | M9: staged updates |
| A real Product Admin | A made-up one, in the tests only. The owner sets up their own from a private link | M8: using the console |
| `SEND_EMAIL_HOOK_SECRET` | Not needed: DayDesk sends every code itself | None |
| `SMS_PROVIDER_API_KEY` | SMS stays off | Later |
| Keys that Vercel holds for production only | Screens that need them say so on previews | All previews |
| A first use of the real file store. Its keys are only on the live site, which has no real pictures yet | The tests keep files in a stand-in that checks each link's signature, size, kind and 5 minutes as the real store does | M5: screenshots and recordings. M20: attachments, which are built. They work on the live site once the owner lets the store accept files from monitor.daydesk.in and work.daydesk.in (Cloudflare, R2, the bucket's Settings, CORS policy) |
| A real PC joined to the live site | The install trial against a stand-in server on GitHub's Windows machine. The site's own tests send the same example messages to the real addresses | M1 |
| A PC that sends activity | The tests send made-up minutes and apps to the real addresses, and Demo Exports has the prototype's activity of 15 to 22 December 2026 | M2 to M7 |
| The video relay and the wake-up channel | In the tests the browser and the made-up PC reach each other directly, and the PC checks in by itself. The calls to both services are tested against made-up answers. The live site has the keys | M6 |
| A certificate to sign the Windows program | The program is unsigned. It is for internal trials only | M1; signing is needed before the pilot |

## Still to be tested on a real PC

- M1: the company code comes from `enrolment_code_renew`, which a signed-in Admin runs. No code exists before that, so this waits for sign-in (M0.4).
- M1: install with a company code against the live site. The PC shows as Unassigned within 2 minutes.
- M1: a stop on that PC appears on One PC, with one alert.
- M1: the clock set 12 minutes off shows as flagged on One PC.
- M1: the program starts again by itself after Windows restarts, and that isn't reported as a stop.
- M1: Microsoft Defender switched on during an install. It is off on GitHub's machine, so the trial there says nothing about it.
- M1: a full working day of check-ins, with sleep and lost internet in between.

- M2: a person's first sign-in to Windows shows the monitoring notice with the company's own name; it is confirmed once, and One PC shows it.
- M2: Quiet mode: no pop-up and no icon, and the program is still listed in Windows.
- M2: a new Windows account on a Multi-user PC shows as "Not matched" on the site, with one alert.
- M2: on an employee-owned PC the private account sends nothing at all.
- M2: One PC shows the PC's real hardware, with the size of its screens in inches and the kind of its disks. GitHub's machine is a virtual one and has neither.
- M2: two people signed in to Windows at once, and switching between them, each with a notice of their own. GitHub's machine has only one signed-in account.
- M2: the notice on a screen set to 125% or 150%, and on two screens.
- M3: 5 minutes without touching the PC show as idle from the start of the gap.
- M3: a private browser window shows its app, and its site if Windows allows it, without a title.
- M3: a figure on the site matches an hour that a person timed by hand, and arrives within 5 minutes.
- M3: work done without internet arrives when it is back.
- M4: 1,000 key presses typed on the PC show as 1,000 on the site, and nowhere is it kept which keys they were.
- M3: an app from the Microsoft Store shows by its own name. GitHub's machine has none.
- M4: clicks and minutes with the mouse match a count by hand, also with a touchpad and with a key held down.
- M5: a new screenshot frequency, blur and off each reach the PC within a minute of saving, and hold for the right account on a Multi-user PC.
- M5: a screenshot of each screen appears on the site within 5 minutes, sharp, at the right time and under the right person, on PCs with one and with two screens.
- M5: the real file store takes a picture through an upload link, refuses one of another size, and refuses a link that is 6 minutes old.
- M5: no picture is taken while the screen is locked or during Private time, and the site says "No screenshot: screen locked".
- M5: with blur on, nothing can be read on the picture that leaves the PC.
- M5: after a screenshot is blurred on the site, the original is gone from the real file store.
- M5: pictures taken without internet arrive when it is back, and the oldest go first when the disk is full.
- M5: a recording of 2 minutes arrives in Recordings, plays in Chrome, Edge and Safari, and has no sound.
- M5: pressing Record twice makes one longer clip, and stopping early saves what there is.
- M5: a recording stops when Private time begins, and isn't kept.
- M5: the PC loses its internet during a recording: the site says "Recording failed: PC went offline.", and the clip is there after it is back.
- M6: video of a real PC shows within a few seconds in Chrome, Edge and Safari, from another network, through the relay.
- M6: the wake-up channel reaches the PC, and an empty or false message on it does nothing but a check-in.
- M6: Screen 1 and Screen 2 change the video, and All screens shows a screenshot of each.
- M6: video goes on after "Keep watching", past the 10 minutes that a relay password works.
- M6: sound is heard only with the company's switch on and after Unmute, comes from the speakers alone, and never from an employee's own PC.
- M6: a live view ends when Private time begins, when the screen locks and when someone else signs in.
- M6: with video blocked by the network, a fresh screenshot comes every 2 to 3 seconds.
- M6: nothing is shown to a viewer before the person at the PC has confirmed the monitoring notice.
- M7: a PC without internet for a day, with work done on it: everything is on the site after it is back, at the right times. The same with the PC's clock put 7 days ahead.
- M7: what is kept can't be read on the PC, or on another PC to which it is copied.
- M7: with the store full, the oldest screenshots go first and every minute of activity arrives.
- M7: an uninstall from Windows' own list opens the window, in both modes. The list says "DayDesk Device Manager".
- M7: a wrong User ID, another company's, and the 6th try each show the words in 03-screens.md section 12, and every Super Admin and Admin is told of each try.
- M7: with the right code, typed at the PC or on the site, the program sends what it still has, removes itself completely, and the seat is free.
- M7: an attempt without internet is refused, and is on the site after the internet is back.
- M7: ending the program or deleting its files without approval doesn't stop it for good, and is reported.
- M13: Windows' own text reader finds at least 90% of the words on a screenshot in under 1 second on an old PC. If it doesn't, the fallback of the PRD.
- M13: words on a real screenshot are found by the search within 5 minutes, in English and with numbers such as SB-77120.
- M13: a document printed from Word, Excel and a PDF reader shows with its name, printer, pages, copies, colour and app, and the right person on a Multi-user PC.
- M13: page images arrive for a laser printer, an inkjet and "Microsoft Print to PDF", and a driver that gives none is reported as such.
- M13: nothing is noted about printing during Private time, nor on an employee's own PC.
- M14: a USB stick shows when it is plugged in and removed, with its name and size, and the right person on a Multi-user PC.
- M14: a scan from Windows Scan and from a scanner maker's own app shows with the scanner, the app and the file's name.
- M14: with clipboard logging off nothing is logged; on, copied text shows with at most 1,000 characters and a picture only as "Image copied". Nothing that a password manager copies is logged.
- M14: joining another Wi-Fi network, a cable, and two minutes without internet show on Network.
- M14: three wrong passwords at the Windows sign-in within 10 minutes raise an alert on a Personal and a Multi-user PC, and nothing on a Shared PC. What is typed as an unknown name is never sent.
- M14: location snapshots name the right town for an office line and for a phone's hotspot.
- M14: the monitoring notice names printing, scans, USB, copied text, the network, about where the PC is and failed sign-ins, before any of it is recorded.
- M14: the Private time button pauses every kind of capture at once. It stays on after the limit, after a lock and after a restart, until the person ends it.
- M14: on an employee's own PC no USB, scan, network or sign-in is sent, and the clipboard only from the work account.
- M9: a PC set up beyond the paid seats records nothing, and starts within a minute of a seat becoming free.
- M9: a PC that is told to update gets the file, checks its fingerprint, installs it and reports the new version within 10 minutes. This part of the program isn't built yet.
- M9: a program whose file has the wrong fingerprint isn't installed.

## Needed before the pilot

- In Supabase, under Authentication: switch off new sign-ups, and ask for passwords of at least 8 characters with letters and digits. A sign-up made around DayDesk opens nothing, and its own forms already ask for such a password; this is a second lock. Also switch on "IP address forwarding" under Rate Limits, so that people at different companies don't share one limit.
- Windows 11 test, needed before the pilot. Windows builds and tests run on one Windows 10 PC until then.
- The Windows program signed with a certificate.
- The owner's own console sign-in, tried from start to finish on the live site once emails are sent.
- The mailbox that customers write to, support@daydesk.in, checked by sending a message to it. The locked page points there.
