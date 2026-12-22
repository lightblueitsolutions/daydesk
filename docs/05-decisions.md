# docs/05-decisions.md

Changelog: v10 (23 Dec 2026): public edition. Some details are kept privately by the owner; nothing the build follows was removed.

| | |
|---|---|
| Product | DayDesk (DD) |
| Document | Decision log |
| Version | 10 |
| Date | 23 Dec 2026 |
| SaaS standard followed | v8.1 (16 Dec 2026) |
| Status | Approved by the owner, 22 Dec 2026 |

Product decisions made earlier stay in 01-prd.md section 13. Tool decisions stay in 02-tool-map.md. They are not repeated or renumbered here.

## 1. Architecture decisions

| # | Date | Decision | Why | Options rejected | Decided by |
|---|---|---|---|---|---|
| AD-01 | 22 Dec 2026 | Each PC has its own device key, which can be cancelled. The server fills in the customer on every row (Q1) | A PC isn't a person and can't sign in like one | One shared key per customer (one leak exposes all its PCs); employee sign-in on the PC | The owner |
| AD-02 | 22 Dec 2026 | All rows in one Supabase database; fastest-growing tables in monthly slices (Q2) | One system to run; old months stay cheap to handle | A second database for activity | The owner |
| AD-03 | 22 Dec 2026 | Slices are by month, not per customer. Corrects the first wording of Q2 | Customers choose different retention; 1,000 customers would mean tens of thousands of slices | Month per customer | Claude, told to the owner |
| AD-04 | 22 Dec 2026 | Files open only through a checked link valid about 5 minutes (Q3) | Files sit outside the database, so they need the same check | Public files; long-lasting links | The owner |
| AD-05 | 22 Dec 2026 | **One database: production. No staging** (Q4) | Owner's order | Separate staging | The owner |
| AD-06 | 22 Dec 2026 | Automatic tests use GitHub's temporary copy; previews use production as Demo Exports only, without the master key (Q5) | Tests wipe data, so they can't run on production | Tests on production | The owner |
| AD-07 | 22 Dec 2026 | PITR starts just before the pilot's data goes in; daily backups until then (Q6) | Only made-up data exists until then | PITR from day one; never | The owner |
| AD-08 | 22 Dec 2026 | Console gets a separate Usage page with totals only (Q7) | Seats and PCs must be counted | No counts; mixing them into the main table | The owner |
| AD-09 | 22 Dec 2026 | Activity within 5 minutes; alerts and online status within 1 minute (Q8) | About 5 times fewer uploads | Everything every minute | The owner |
| AD-10 | 22 Dec 2026 | Audit trail kept at least 5 years, no automatic delete in version 1 (Q9) | Meets both §10.1 and the PRD | Delete at exactly 5 years | The owner |
| AD-11 | 22 Dec 2026 | The Windows program writes through its own checked function, never the master key | §6.7: the master key is for background jobs only | Master key at the upload entrance | Claude |
| AD-12 | 22 Dec 2026 | One shared scope picker table for rules and viewing scope | Same choices in both; PRD decision of 21 Dec | Two separate designs | PRD |
| AD-13 | 22 Dec 2026 | Whole-PC signals stay off on employee-owned PCs until spike #3's report is read | Protects accounts that must never be recorded | On by default | Claude, confirmed by the owner |
| AD-14 | 22 Dec 2026 | The build runs without asking the owner. It decides by 04-architecture.md section 15 and logs each choice | Owner's order | Asking at each gap | The owner |
| AD-15 | 22 Dec 2026 | It still stops for four things: spending, real customer data, an [NN] rule that can't be met, and going live or messaging real people | These can't be undone, or only the owner may do them | No stops at all | Claude, confirmed by the owner |
| AD-16 | 22 Dec 2026 | PRD wins on behaviour; prototype wins on looks; a picture test compares every screen | Owner wants both very close | Judging likeness by eye | Claude, from the owner's instruction |
| AD-17 | 22 Dec 2026 | Unstated numbers (breaks, thresholds, risk score, picture quality) get a default now | The build would otherwise have to ask or invent | Leaving them open | Claude; section 21 confirmed by the owner |
| AD-18 | 22 Dec 2026 | Rules can send browser push and SMS as well as email. SMS starts off | Owner, Screens thread | Email only | The owner |
| AD-19 | 22 Dec 2026 | Rule messages carry a link, never images or screen text | An outside address would skip the permission checks | Attaching the screenshot | Claude, confirmed by the owner |
| AD-20 | 22 Dec 2026 | Every Monitor and Work screen works on a phone, live view and screenshots included. Replaces PRD J9 | Owner, Screens thread | Computer only | The owner |
| AD-21 | 22 Dec 2026 | Database changes reach production only through Supabase's GitHub connection, on merge. No separate GitHub job. Automatic branching stays off | Owner connected it; one route means nothing is applied twice | A GitHub job using an access token and the database password | The owner; the single-route rule by Claude |
| AD-22 | 22 Dec 2026 | DayDesk is a disclosed product: the program is always listed, people are told the PC is monitored, and it never tries to get past antivirus. Details: 06-build-plan.md section 1, DC-1 to DC-7 | People know they are monitored | A program people are not told about | The owner |
| AD-23 | 22 Dec 2026 | DayDesk's email goes through Zoho CPaaS (formerly ZeptoMail), India account, instead of Resend. One sender part and one key stay | The owner's choice of supplier | Resend; Postmark; Amazon SES | The owner. Set up later. Backup: Resend |
| AD-24 | 22 Dec 2026 | One R2 bucket, `daydesk`, for all files. Preview links get no file key | Owner wants one, like the one database; no key on previews means they can't reach customer files | A second bucket for demo files | The owner; no key on previews by Claude |
| AD-25 | 22 Dec 2026 | A PC is woken for live view by an empty message; the real command comes at its normal check-in. `DEVICE_TOKEN_SIGNING_KEY` is dropped | A key that signs passes Supabase accepts could also sign one for the master role (§6.7 [NN]) | A signing key registered in Supabase; a sign-in account per PC | Claude |

## 2. Overrides of the standard

| Rule | Type | What we do instead | Why | Risk |
|---|---|---|---|---|
| §24.6, §24.10 console contents | **[NN] exception, approved by the owner 22 Dec 2026** | Separate Usage page, totals only | Seats must be counted | Totals only: no names or activity |
| §19.1 environments | [DEFAULT] | One production database, no staging | Owner's order | Kept low by the rules in 04-architecture.md section 9 |
| §4.1 file storage | [DEFAULT] | Cloudflare R2 instead of Supabase Storage | Suits a product that shows many pictures | Low: one more supplier |
| §11.6 Resend as the email service | [DEFAULT] | Zoho CPaaS. The rest of §11.6 stays, including its one-key [NN] rule | The owner's choice | Kept low by the send limits in 04-architecture.md section 6.1 |
| §7.2 email required for every user | [DEFAULT] | Email only for people who sign in | Monitored-only people have no login | Low |
| §14, §21 no demo data in production | [DEFAULT], confirmed by the owner | Demo Exports stays, marked as demo | Preview links need a safe customer | Low: kept apart like any customer |

## 3. Safeguards the build must keep

1. Checks must pass, and any needed yes and backup come, before a merge that changes the database (AD-21, 04-architecture.md section 9). PITR is on from the pilot.
2. Only the clean-up jobs can delete files.
3. The Windows program checks each update's fingerprint before installing it, and is code-signed before the pilot (DC-4).
4. Whole-PC signals stay off on employee-owned PCs until spike #3's report is read (AD-13).
5. Every PRD line has an automatic test, each milestone gets a second, fresh Claude review, and a security hardening stage comes before real customers (M30).
