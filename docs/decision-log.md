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
| 2026-12-23 | M1 | The Windows program is .NET 10, one self-contained file that is both installer and program | Long-term support; nothing else has to be installed on the PC | .NET 11 (shorter support); a separate installer tool |
| 2026-12-23 | M1 | The company's enrolment code travels in the installer's file name | The file itself stays the same for everyone, so signing it later isn't broken | Writing the code into each company's file |
| 2026-12-23 | M1 | A power cut or a Windows restart is not reported as tampering; a kill or a stop by a person is, with server time | Power cuts are common and nobody stopped the program | Reporting every start after an unclean end |
| 2026-12-23 | M1 | A join request carries its own number, kept until the join succeeds | A lost reply must not create a second PC (04-architecture.md section 18) | Enrolling again as a new PC |
| 2026-12-23 | M1 | Uploads have their own retry timing, apart from the one-minute check-in | A broken upload must not make a healthy PC look offline | One retry timing for both |
| 2026-12-23 | M1 | Commands and the status field of the check-in come with M5 to M7, when something uses them | Nothing in M1 sends or reads them | Adding fields nobody uses |
