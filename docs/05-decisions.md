# docs/05-decisions.md

Changelog: v9 (22 Dec 2026): AD-25 (no signing key for PCs) added.
Earlier: v8 (22 Dec 2026): AD-24 (one file bucket) added.
Earlier: v7 (22 Dec 2026): AD-23 confirmed by the owner in words.
Earlier: v6 (22 Dec 2026): AD-23 (email through Zoho CPaaS) added.
Earlier: v5 (22 Dec 2026): AD-21 (how database changes reach production) and AD-22 (disclosed product) added.
Earlier: v4 (22 Dec 2026): approved by the owner; every "to confirm" entry closed.
Earlier: v3 (22 Dec 2026): AD-18 to AD-20 added from the Screens answers.
Earlier: v2 (22 Dec 2026): AD-14 to AD-17 and one accepted risk added.
Earlier: v1 (22 Dec 2026): first version, architecture decisions only.

| | |
|---|---|
| Product | DayDesk (DD) |
| Document | Decision log |
| Version | 9 |
| Date | 22 Dec 2026 |
| SaaS standard followed | v8.1 (16 Dec 2026) |
| Status | Approved by the owner, 22 Dec 2026 |
| Owner rule | Never mention the owning company |

Product decisions made earlier stay in 01-prd.md section 13. Tool decisions stay in 02-tool-map.md. They are not repeated or renumbered here.

## 1. Architecture decisions

| # | Date | Decision | Why | Options rejected | Decided by |
|---|---|---|---|---|---|
| AD-01 | 22 Dec 2026 | Each PC has its own device key, which can be cancelled. The server fills in the customer on every row (Q1) | A PC isn't a person and can't sign in like one | One shared key per customer (one leak exposes all its PCs); employee sign-in on the PC | The owner |
| AD-02 | 22 Dec 2026 | All rows in one Supabase database; fastest-growing tables in monthly slices (Q2) | One system to run; old months stay cheap to handle | A second database for activity | The owner |
| AD-03 | 22 Dec 2026 | Slices are by month, not per customer. Corrects the first wording of Q2 | Customers choose different retention; 1,000 customers would mean tens of thousands of slices | Month per customer | Claude, told to the owner |
| AD-04 | 22 Dec 2026 | Files open only through a checked link valid about 5 minutes (Q3) | Files sit outside the database, so they need the same check | Public files; long-lasting links | The owner |
| AD-05 | 22 Dec 2026 | **One database: production. No staging** (Q4) | Owner's order | Separate staging now; separate staging before the pilot (Claude's recommendation) | The owner |
| AD-06 | 22 Dec 2026 | Automatic tests use GitHub's temporary copy; previews use production as Demo Exports only, without the master key (Q5) | Tests wipe data, so they can't run on production | Tests on production | The owner |
| AD-07 | 22 Dec 2026 | PITR starts just before the pilot's data goes in; daily backups until then (Q6) | About ₹8,500 a month with nothing to protect yet | PITR from day one; never | The owner |
| AD-08 | 22 Dec 2026 | Console gets a separate Usage page with totals only (Q7) | Seats and PCs must be counted to bill per PC | Billing without counts; mixing it into the main table | The owner |
| AD-09 | 22 Dec 2026 | Activity within 5 minutes; alerts and online status within 1 minute (Q8) | About 5 times fewer uploads | Everything every minute | The owner |
| AD-10 | 22 Dec 2026 | Audit trail kept at least 5 years, no automatic delete in version 1 (Q9) | Meets both §10.1 and the PRD | Delete at exactly 5 years | The owner |
| AD-11 | 22 Dec 2026 | The Windows program writes through its own checked function, never the master key | §6.7: the master key is for background jobs only | Master key at the upload entrance | Claude |
| AD-12 | 22 Dec 2026 | One shared scope picker table for rules and viewing scope | Same choices in both; PRD decision of 21 Dec | Two separate designs | PRD |
| AD-13 | 22 Dec 2026 | Whole-PC signals stay off on employee-owned PCs until spike #3's report is read | Protects accounts that must never be recorded | On by default | Claude, confirmed by the owner |
| AD-14 | 22 Dec 2026 | The build runs without asking the owner. It decides by 04-architecture.md section 15 and logs each choice | Owner's order: no questions, no code review | Asking at each gap | The owner |
| AD-15 | 22 Dec 2026 | It still stops for four things: spending, real customer data, an [NN] rule that can't be met, and going live or messaging real people | These can't be undone, or only the owner may do them | No stops at all | Claude, confirmed by the owner |
| AD-16 | 22 Dec 2026 | PRD wins on behaviour; prototype wins on looks; a picture test compares every screen | Owner wants both very close | Judging likeness by eye | Claude, from the owner's instruction |
| AD-17 | 22 Dec 2026 | Unstated numbers (breaks, thresholds, risk score, picture quality) get a default now | The build would otherwise have to ask or invent | Leaving them open | Claude; section 21 confirmed by the owner |
| AD-18 | 22 Dec 2026 | Rules can send browser push and SMS as well as email. SMS starts off | Owner, Screens thread | Email only | The owner |
| AD-19 | 22 Dec 2026 | Rule messages carry a link, never images or screen text | An outside address would skip the permission checks | Attaching the screenshot | Claude, confirmed by the owner |
| AD-20 | 22 Dec 2026 | Every Monitor and Work screen works on a phone, live view and screenshots included. Replaces PRD J9 | Owner, Screens thread | Computer only | The owner |
| AD-21 | 22 Dec 2026 | Database changes reach production only through Supabase's GitHub connection, on merge. No separate GitHub job. Automatic branching stays off | Owner connected it; one route means nothing is applied twice | A GitHub job using an access token and the database password | The owner; the single-route rule by Claude |
| AD-22 | 22 Dec 2026 | DayDesk is a disclosed product: the program is always listed, people are told the PC is monitored, and it never tries to get past antivirus. Details: 06-build-plan.md section 1, DC-1 to DC-7 | People know they are monitored | The earlier hidden design | The owner |
| AD-23 | 22 Dec 2026 | DayDesk's email goes through Zoho CPaaS (formerly ZeptoMail), India account, instead of Resend. One sender part and one key stay | Up to 100 domains against 3 on Resend's free plan; pay only for emails sent | Resend Pro; Postmark; Amazon SES | The owner. Set up later: Zoho hasn't accepted daydesk.in yet. Backup if it refuses: Resend Pro |
| AD-24 | 22 Dec 2026 | One R2 bucket, `daydesk`, for all files. Preview links get no file key | Owner wants one, like the one database; no key on previews means they can't reach customer files | A second bucket for demo files | The owner; no key on previews by Claude |
| AD-25 | 22 Dec 2026 | A PC is woken for live view by an empty message; the real command comes at its normal check-in. `DEVICE_TOKEN_SIGNING_KEY` is dropped | A key that signs passes Supabase accepts could also sign one for the master role (§6.7 [NN]) | A signing key registered in Supabase; a sign-in account per PC | Claude |

## 2. Overrides of the standard

| Rule | Type | What we do instead | Why | Risk |
|---|---|---|---|---|
| §24.6, §24.10 console contents | **[NN] exception, approved by the owner 22 Dec 2026** | Separate Usage page, totals only | Needed for per-PC billing | Low: no names or activity |
| §19.1 environments; Studio SOP "nothing built against production" | [DEFAULT] | One production database, no staging | Owner's order | **High once real data is in:** a wrong change reaches it without a full rehearsal |
| §4.1 file storage | [DEFAULT] | Cloudflare R2 instead of Supabase Storage | R2 doesn't charge for sending files to browsers | Low: one more supplier |
| §11.6 Resend as the email service | [DEFAULT] | Zoho CPaaS. The rest of §11.6 stays, including its one-key [NN] rule | More domains, no monthly fee | Medium: prepaid credits and a daily limit can stop sign-in codes (04-architecture.md section 6.1) |
| §7.2 email required for every user | [DEFAULT] | Email only for people who sign in | Monitored-only people have no login | Low |
| §14, §21 no demo data in production | [DEFAULT], confirmed by the owner | Demo Exports stays, marked as demo | Preview links need a safe customer | Low: kept apart like any customer |

## 3. Risks accepted

| Risk | Impact | What reduces it |
|---|---|---|
| One database, changed automatically on merge (AD-21) | A bad change could damage real data | Checks must pass, and any needed yes and backup come, before the merge; Section 9 rules in 04-architecture.md; PITR from the pilot |
| No second copy of files | A deleted file can't be recovered | Only clean-up jobs can delete |
| Unsigned program until just before the pilot (DC-4) | Windows warnings; customer IT may refuse it | Update fingerprint check; setup guide; signed before the pilot |
| Spike details not seen | Some features on employee-owned PCs may be cut | Safe default: off |
| No person reviews the code | A mistake could go live unseen | Automatic tests for every PRD line; a second Claude review per milestone; Security Hardening (VAPT) stage before real customers |
