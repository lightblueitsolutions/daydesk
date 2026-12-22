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
| 2026-12-23 | M0.4 | A wrong password allows 3 tries and then a 15-minute wait, counted for the person on every device | 06-build-plan.md M0.4 names 3; the counter lives in the database, so a new browser doesn't start again | 5 tries, or a counter in the browser |
| 2026-12-23 | M0.4 | An unknown name counts down in the same words and at about the same speed as a real one | The answer must not tell a stranger who has an account | A different message |
| 2026-12-23 | M0.4 | A password needs 8 to 128 characters with a letter and a digit | The security rules for the product; the prototype's 12 is sample text | 12 characters |
| 2026-12-23 | M0.4 | DayDesk makes and sends every code and link itself. Supabase only keeps the passwords and signs the sign-in | One look and one place for every email, and no email hook to look after | Supabase's own emails |
| 2026-12-23 | M0.4 | The server key is also used at sign-in, for the functions that find a name, check a code and open an invitation. It still can't touch a table | Nobody is signed in yet at that moment, so nobody else can ask | Opening these functions to every visitor |
| 2026-12-23 | M0.4 | Preview links let in Demo Exports' people only, and have no codes and no invitations | They use the live database without the server key | The server key on previews |
| 2026-12-23 | M0.4 | A new password signs out every device | Whoever knew the old one is out at once | Leaving other devices signed in |
| 2026-12-23 | M0.4 | Every full page load and every change checks that the session is still alive. Moving between pages doesn't ask twice, because every read is checked by the database | Signing out has to end the session on the server, without slowing each click | Trusting the token until it ends |
| 2026-12-23 | M0.4 | The sign-in button never rests during the 15-minute wait, and the page doesn't say that the owner got an email | Someone else may sign in on the same computer, and an attacker shouldn't learn who was told | The prototype's resting button and sentence |
| 2026-12-23 | M0.4 | My profile tells everyone that they can't change their own monitoring settings, in both monitoring modes | Being monitored is never a secret (06-build-plan.md section 1) | The prototype's shorter text in Background mode |
| 2026-12-23 | M0.4 | The Account part of My profile is built now, and Monitor and Work both open it until their own first pages exist | A person needs somewhere to land, and their username is theirs to change | An empty page |
| 2026-12-23 | M0.4 | An invitation for the made-up Super Admin of Demo Exports is part of the release. Only the link's fingerprint is in the code | Someone has to be first, and an invitation is the only way in | A password in the code |
