# Decision log

One line for every choice the approved documents don't settle (04-architecture.md section 15.2).

| Date | Milestone | What was decided | Why | What was rejected |
|---|---|---|---|---|
| 2026-12-23 | Import | The import also adds a blank Next.js page | Vercel's build check fails on a repository without a site, and nothing merges with a failed check | Merging the documents with a failed check |
| 2026-12-23 | Import | npm, Node 26, plain CSS from the prototype's files, no CSS framework | Node 26 is what the Vercel project runs; the prototype's CSS is the only colour source | pnpm; Tailwind |
| 2026-12-23 | M0.1 | One check, "All checks passed", fails unless every other check succeeded | The rule on `main` then never needs changing when a check is added | Adding each check to the rule |
| 2026-12-23 | M0.1 | Our own secret check, on top of GitHub's push protection | It knows DayDesk's key names, reads every commit of a change, and can be tested here | A third-party scanner only |
| 2026-12-23 | M0.1 | Sentry gets errors only: no page timings, no screen replay, no visit counts, no console text, no source lines. The report is rebuilt from a short list of safe parts | Shows the least data | Deleting known risky parts from the full report |
| 2026-12-23 | M0.1 | The first database change makes every new table and function closed until it is opened by name | Harmless, and every later milestone stands on it | A throwaway test change |
| 2026-12-23 | M0.1 | A "Live check" opens the live site after each release and fails if the new version isn't there | The build machine can't open the live site itself | Checking Vercel's status only |
| 2026-12-23 | M0.1 | TypeScript 6 and ESLint 9 | Next.js's code rules don't support newer ones yet | TypeScript 7, ESLint 10 |
| 2026-12-23 | Public edition | Amounts of money in the prototype are samples. Prices are set in the console | Prices are never in code (00-brief.md section 6) | Fixed amounts in the code |
| 2026-12-23 | Public edition | When the secret check can't find the commit to start from, it reads the whole history | The history of `main` was replaced once | Skipping the check |
| 2026-12-23 | M0.2 | The frame is built from parts, and the live site shows a menu link only when its page exists. The full menu can be seen on previews, in fixture pages that a release never contains | No link may lead nowhere (06-build-plan.md section 2) | The full menu from the first day |
| 2026-12-23 | M0.2 | `tokens.css`, `console.css` and the prototype's `app.css` (here `additions.css`) are copied unchanged, and a test compares them with the prototype. `product.css` holds only layout, never a colour | One source of colours | Rewriting the styles |
| 2026-12-23 | M0.2 | Page addresses are the prototype's own names, such as `/mon-home` | The screens list and the prototype already use them | New addresses |
| 2026-12-23 | M0.2 | The device remembers the view, the location and closed banners in cookies, and open menu groups in its own storage | The server needs the first three to draw the page right the first time | Saving them to the person's record |
| 2026-12-23 | M0.2 | On a phone everything tapped is at least 44 px, search is an icon until it is tapped, and location and clock move into the menu | 03-screens.md section 11 | The prototype's smaller sizes |
| 2026-12-23 | M0.2 | The profile button opens a side panel with My profile and Sign Out | The prototype's "View as" is a demonstration tool (03-screens.md section 17) | Keeping "View as" |
| 2026-12-23 | M0.2 | Closing a form with unsaved typing asks once, inside the same pop-up | Typing is never lost by accident, without a second pop-up | The browser's own question |
| 2026-12-23 | M0.2 | Pop-ups and side panels use the browser's own dialog | It keeps the keyboard inside and gives it back | A library |
| 2026-12-23 | M0.2 | The running-task time and bar join the frame with the task timer (M23), and the bell remembers what was seen with the notifications table (M15) | There is nothing to show or store before then | Buttons that do nothing |
| 2026-12-23 | M0.2 | Refresh and a change of location try the connection first | Without internet the browser would replace the page and lose what was typed | Refreshing blindly |
| 2026-12-23 | M0.2 | A hidden "Skip to the page" link shows on the first Tab, and the search box shows a ring when the keyboard is in it | Everything works by keyboard (03-screens.md section 4) | 44 presses to reach the page |
| 2026-12-23 | M0.2 | An automatic accessibility check (axe) reads every sample screen and panel in both views | It found pale text that the picture test let through | Pictures only |
| 2026-12-23 | M0.3 | The tables for people, places, teams, roles and scopes are made now, read-only. Their screens and the functions that change them come in M0.4 to M0.7 | The role and scope checks can't be real without them, and the Windows program and the console build on these checks | Stand-in tables, replaced later |
| 2026-12-23 | M0.3 | The database looks up who is asking on each request, instead of trusting the customer written in the sign-in token | A person who leaves loses access at once, not when the token ends | The token's own claims |
| 2026-12-23 | M0.3 | "Their teams" means the teams a person runs and the teams below. Being a reporting manager opens nothing | 03-screens.md P7 decides it | Counting reporting managers too |
| 2026-12-23 | M0.3 | An exception in a viewing scope also hides a person who is in the manager's team | The prototype does this, and showing less is the safer choice | Teams always win |
| 2026-12-23 | M0.3 | Every link between customer tables carries the customer, so a row can't point at another customer's row | A second wall behind the read rules | Checking it in each function |
| 2026-12-23 | M0.3 | The audit trail refuses edits, deletes and emptying, from the database owner too. Only someone who first removes the protection itself could change it. Its rows aren't chained together with fingerprints yet | A chain can start at any later row | A chain now, which makes every change wait its turn |
| 2026-12-23 | M0.3 | Demo Exports' people have no mobile numbers, their addresses end in .example, and its office numbers start with 0 after the area code | A message or call can never reach a real person by mistake | The prototype's made-up numbers, which could be someone's |
| 2026-12-23 | M0.3 | Emails and usernames show only to people who may open User Master, and mobile numbers only through a checked function. Names follow teams and viewing scope alone | Switching off User Master for a role must hide contact details, while other screens still need names | One rule for all of it |
| 2026-12-23 | M0.3 | The server key can't touch tables. It can run only the functions opened to it by name | It skips row security, so a stolen key would otherwise read everything | Supabase's default, full access |
| 2026-12-23 | M0.3 | A role's kind (Admin, Manager, Employee, View Only) can't be changed after it is made | It could otherwise keep a right that its new kind may never have | Removing rights when the kind changes |
| 2026-12-23 | M1 | The Windows program is .NET 10, one self-contained file that is both installer and program | Long-term support; nothing else has to be installed on the PC | .NET 11 (shorter support); a separate installer tool |
| 2026-12-23 | M1 | The company's enrolment code travels in the installer's file name | The file itself stays the same for everyone, so signing it later isn't broken | Writing the code into each company's file |
| 2026-12-23 | M1 | A power cut or a Windows restart is not reported as tampering; a kill or a stop by a person is, with server time | Power cuts are common and nobody stopped the program | Reporting every start after an unclean end |
| 2026-12-23 | M1 | A join request carries its own number, kept until the join succeeds | A lost reply must not create a second PC (04-architecture.md section 18) | Enrolling again as a new PC |
| 2026-12-23 | M1 | Uploads have their own retry timing, apart from the one-minute check-in | A broken upload must not make a healthy PC look offline | One retry timing for both |
| 2026-12-23 | M1 | Commands and the status field of the check-in come with M5 to M7, when something uses them | Nothing in M1 sends or reads them | Adding fields nobody uses |
| 2026-12-23 | M1 | The three device functions are open to visitors and check a code or key first; the site's `/api/device` addresses pass messages on with the publishable key | The Windows program has no sign-in, and AD-11 forbids the server key for it | The server key; a sign-in for each PC |
| 2026-12-23 | M1 | `/api/device` answers 404 on previews | Previews share the live database | Letting test versions write to it |
| 2026-12-23 | M1 | `pc_events` keeps each event a PC reports, by the PC's own id for it | An upload sent twice must be saved once, and One PC counts today's stops | Counting from alerts only |
| 2026-12-23 | M1 | The `alerts` table starts in M1 with tampering only. Rules, review and sending join it in M16 | M1 must make the alert, and nothing reviews it before then | Waiting for M16 |
| 2026-12-23 | M1 | A stop within 10 minutes of an alert's first stop counts on that alert | One alert per 10 minutes, as the prototype's rule says | A window that moves with each stop, which could go on for ever |
| 2026-12-23 | M1 | A PC counts as online when it checked in during the last 2 minutes | It checks in each minute, so one missed check-in isn't shown as offline | 1 minute; 5 minutes |
| 2026-12-23 | M1 | Joining is written to the audit trail; each check-in isn't | A check-in each minute for each PC would bury everything else. Last seen is on the PC | Auditing every call |
| 2026-12-23 | M1 | At most 500 PCs an hour can join with one customer's code | It limits what a leaked installer can do, and fits the largest roll-out in one evening | No limit; a limit for each internet address, which whole offices share |
| 2026-12-23 | M1 | A cancelled key stops at the PC's next contact, and the PC then records nothing | The PC can't be reached before it asks | None |
| 2026-12-23 | M1 | A stop with a future time, or one over 30 days old, is kept with the time it arrived | The offline store keeps 7 days, so such a time comes from a wrong clock. Changing the clock must not hide a stop | Refusing it; keeping any time |
| 2026-12-23 | M1 | One PC can send at most 1,000 events an hour. Above that it waits and keeps them | A copied key can't fill the database | No limit |
| 2026-12-23 | M1 | A PC whose key was cancelled joins again as a new PC, with a new number. The installer must run after the PC has learnt that its key is cancelled, which takes a minute online | The old PC's history stays with the old PC, and nobody can take over its place with only the company's code | Giving the old PC a new key |
| 2026-12-23 | M1 | A locked customer's PCs keep checking in and are told what they were told before. Recording nothing after the 15 days comes with locking (M8 and M9) | Nothing records in M1, and no customer can be locked yet | Half of the locking rules now |
| 2026-12-23 | M1 | Demo Exports' PCs keep fixed last-seen times, so on the live site they show as offline | No real PC stands behind them, and saying they are online would be untrue. The picture tests use a fixed clock | A job that keeps them looking online |
| 2026-12-23 | M1 | The site's and the Windows program's tests read one file of example messages (`windows/messages/messages.json`) | Neither side can change a name alone | Two sets of examples |
| 2026-12-23 | M1 | The install trial also runs on GitHub's Windows machine for each change | It proves joining, the installed-programs list, restarting and removal each time. It doesn't replace the trial on a real PC | Trials by hand only |
