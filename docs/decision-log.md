# Decision log

One line for every choice the approved documents don't settle (04-architecture.md section 15.2).

| Date | Milestone | What was decided | Why | What was rejected |
|---|---|---|---|---|
| 2026-12-23 | Import | The documents say "the owner" where the originals used the owner's first name | The repository is public and must not hold real people's details | Importing the originals unchanged |
| 2026-12-23 | Import | One clause about other products was cut from 02-tool-map.md | It isn't about DayDesk and the repository is public | Keeping it |
| 2026-12-23 | Import | The import also adds a blank Next.js page | Vercel's build check fails on a repository without a site, and nothing merges with a failed check | Merging the documents with a failed check |
| 2026-12-23 | Import | npm, Node 26, plain CSS from the prototype's files, no CSS framework | Node 26 is what the Vercel project runs; the prototype's CSS is the only colour source | pnpm; Tailwind |
