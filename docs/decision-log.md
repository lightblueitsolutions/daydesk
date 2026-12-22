# Decision log

One line for every choice the approved documents don't settle (04-architecture.md section 15.2).

| Date | Milestone | What was decided | Why | What was rejected |
|---|---|---|---|---|
| 2026-12-23 | Import | The documents say "the owner" where the originals used the owner's first name | The repository is public and must not hold real people's details | Importing the originals unchanged |
| 2026-12-23 | Import | One clause about other products was cut from 02-tool-map.md | It isn't about DayDesk and the repository is public | Keeping it |
| 2026-12-23 | Import | The import also adds a blank Next.js page | Vercel's build check fails on a repository without a site, and nothing merges with a failed check | Merging the documents with a failed check |
| 2026-12-23 | Import | npm, Node 26, plain CSS from the prototype's files, no CSS framework | Node 26 is what the Vercel project runs; the prototype's CSS is the only colour source | pnpm; Tailwind |
| 2026-12-23 | M0.1 | One check, "All checks passed", fails unless every other check succeeded | The rule on `main` then never needs changing when a check is added | Adding each check to the rule |
| 2026-12-23 | M0.1 | Our own secret check, on top of GitHub's push protection | It knows DayDesk's key names, reads every commit of a change, and can be tested here | A third-party scanner only |
| 2026-12-23 | M0.1 | Sentry gets errors only: no page timings, no screen replay, no visit counts, no console text, no source lines. The report is rebuilt from a short list of safe parts | Shows the least data | Deleting known risky parts from the full report |
| 2026-12-23 | M0.1 | The first database change makes every new table and function closed until it is opened by name | Harmless, and every later milestone stands on it | A throwaway test change |
| 2026-12-23 | M0.1 | A "Live check" opens the live site after each release and fails if the new version isn't there | The build machine can't open the live site itself | Checking Vercel's status only |
| 2026-12-23 | M0.1 | TypeScript 6 and ESLint 9 | Next.js's code rules don't support newer ones yet | TypeScript 7, ESLint 10 |
