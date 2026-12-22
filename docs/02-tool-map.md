docs/02-tool-map.md

# DayDesk — Technical Feasibility & POC (Tool map)

- **Product:** DayDesk (code: DD)
- **Document:** Technical Feasibility & POC — tool map (Stage 3)
- **Version:** 1.6 (Draft)
- **Changelog:** v1.6 (22 Dec 2026): email moves from Resend to Zoho CPaaS, formerly ZeptoMail (AD-23). "Resend" in the summary block at the end is history.
- **Earlier:** v1.5 (22 Dec 2026): owner reported all 7 spikes PASS; Stage 3 gate now READY.
- **Earlier:** v1.4 (21 Dec 2026): spike #5 now also tests keyword-triggered recording timing; confirmed flexible rule scope, rule validity and rule actions are database + agent only, no new tool.
- **Earlier:** v1.3 (21 Dec 2026): owner decision — real live video for one PC at a time only; the 4-at-once grid shows fresh screenshots; a PC with two monitors streams one monitor at a time with a switch.
- **Earlier:** v1.2 (21 Dec 2026): owner decision — no code-signing certificate for the pilot; DayDesk ships unsigned until a paying customer's revenue covers it; design rules added for an unsigned agent (no kernel driver, own update check, Defender exclusion step).
- **Earlier:** v1.1 (21 Dec 2026): OCR uses the older Windows OCR (the newer one needs an NPU chip most office PCs lack); spike #5 gets a pass mark; cloud OCR priced and ruled out; code-signing certificate moved to just before the pilot, spike #2 runs unsigned first.
- **Date:** 21 Dec 2026
- **SaaS standard followed:** v8.1 (16 Dec 2026)
- **Status:** Draft — not yet approved by the owner
- **Reads from:** 00-brief.md (v4, approved), 01-prd.md (v5, approved 21 Dec 2026)

> **What this document is for.** Stage 3 answers one question: *can DayDesk actually be built on the tools we use, and does it still make money at ₹750 per PC?* It lists every feature, says whether our standard tools (Supabase + Vercel + Zoho CPaaS) can do it, names the extra tool where they can't, works out the running cost per PC, and lists the small test builds ("spikes") that must pass before Claude Code starts the real build. It is a plan, not code.

> **A spike** is a throwaway test build. It proves one risky thing works, then it is thrown away. The real product is not built from it. Spikes are run in Claude Code, on a real Windows PC, by the owner.

---

## 1. The short answer

1. **DayDesk is buildable on our stack**, with **one tool added** that the standard doesn't cover: a **live-video relay** (Cloudflare) for live view. Everything else is Supabase + Vercel + Zoho CPaaS + Cloudflare R2 (file storage) + Sentry, which are all already in our standard.
2. **The money works.** [Likely] Infra costs about **₹30–55 per PC per month** at full 3-year storage, against the **₹750** price — roughly **4%–7%**. The ₹750 price holds with a wide margin. The ₹150 Work-user price costs almost nothing in infra (no media, just database rows).
3. **The biggest risk is not live video — it is the Windows program itself.** Three things must be proven before the build: that a background agent survives antivirus, that capture can be limited to chosen Windows accounts, and that live video works out of a background service. These are spikes #1–#3.
4. **No single spend is above ₹50,000.** The one near the line is the Windows code-signing certificate (~₹25,000–₹40,000 a year); it is required for the product to install without scaring Windows and antivirus.
5. **One architecture decision is made here:** all media (screenshots, recordings, printed-page images) goes to **Cloudflare R2**, not Supabase Storage, because R2 charges **nothing** to send files to a browser and Supabase charges ₹7–8 per GB. Managers view screenshots constantly, so this one choice is most of the margin. This closes open question Q-8.

---

## 2. Red-flag check (the risky things in DayDesk)

The standard lists the things Supabase + Vercel + Zoho CPaaS can't do well on their own. Here is every one, against DayDesk:

| Red flag | In DayDesk? | Verdict | Spike |
|---|---|---|---|
| Live video / screen streaming | Yes — live view (D5) | Needs a relay tool (Cloudflare) | **#1** |
| An installed desktop program | Yes — the whole Windows agent | The core build; must survive antivirus | **#2** |
| Capturing only part of a machine | Yes — per-Windows-account on Multi-user and Employee-owned PCs (Q-6, Q-15) | Must be proven limitable | **#3** |
| Hiding a program from the user | Yes — Background mode, Programs-list (Q-11) | Risky; likely partly cut | **#4** |
| AI / cost of AI | Yes — screen-text reading (OCR) | Use Windows' built-in OCR, on the PC, free | **#5** |
| Long / retrying background work, offline use | Yes — 7-day offline store, self-update, tamper-restart (B6, B8, B9) | Standard desktop patterns | **#6** |
| Live audio | Yes, *maybe* — speaker sound in live view (C14) | Build only if cheap and feasible | **#7** |
| Large file processing | Screenshots, recordings | Handled on the PC and by R2; not heavy server work | — |
| Heavy reports / exports | Yes — reports + full data export (A10, I1) | Vercel can do it; large exports run as a background job | note in §6 |
| SMS / WhatsApp / calls | No — email only | Not needed | — |
| Payments | No — no gateway in the product | Not needed | — |
| Hardware / browser extension | No | Not needed | — |

Eight items need checking; **seven become spikes**, and large exports get a design note. Everything else our stack already covers.

---

## 3. Feature-by-feature: can our stack do it?

"Native" = Supabase + Vercel + Zoho CPaaS do it with nothing added. Costs are explained in §5; here they are only marked Low / Watch / New-tool.

### 3.1 The Windows program (the agent)

| What it must do | Native? | Tool | Cost | Risk |
|---|---|---|---|---|
| Run as a protected Windows service, restart if stopped, log tampering (B6) | No | Windows service, written by Claude Code in C# (.NET) | Low | Medium — must survive antivirus (spike #2) |
| Background mode: no icon, no pop-up, nothing in taskbar (B5) | No | The agent | Low | **High** — this is what antivirus flags (spike #2) |
| Stay out of the Windows Programs list (Q-11) | No | The agent | Low | **High** — likely cut; see §4 and spike #4 |
| Capture only chosen Windows accounts on Multi-user / Employee-owned PCs (B3, Q-6, Q-15) | No | The agent | Low | **High** — must be proven (spike #3) |
| 7-day offline store, encrypted, resend on reconnect (B9) | No | The agent, local encrypted file | Low | Low (spike #6) |
| Self-update, staged to a few PCs first (B8) | No | The agent + a file on R2 | Low | Low (spike #6) |
| Uninstall needs approver User ID + email code (B7) | Partly | Agent + Supabase + Zoho CPaaS | Low | Low |
| PC health: last seen, version, clock drift (B10) | Yes | Supabase | Low | Low |
| Hardware inventory (B11) | No | The agent reads it, sends to Supabase | Low | Low |

### 3.2 What is captured

| What | Native? | Tool | Cost | Risk |
|---|---|---|---|---|
| Worked/idle time, first/last activity (C1) | Yes | Agent → Supabase | Low | Low |
| Apps & websites with address and time (C2) | Yes | Agent → Supabase | Watch — row volume | Low |
| Key-press counts, clicks, mouse minutes, WPM (C3) | Yes | Agent → Supabase | Low | Low |
| Screenshots, per screen, 1 min–4 hr, 4 setting levels (C4, C5) | Partly | Agent captures; **R2** stores; Supabase holds the index | **Watch — main cost** | Low |
| Recordings on a rule or from live view (C6) | Partly | Agent captures; **R2** stores | Watch | Low |
| Screen-text reading / OCR (C7) | No | **Windows built-in OCR, on the PC** | **Free** | Low (spike #5) |
| Print jobs + image of every page (C8) | No | Agent captures; **R2** stores image | Low | Low |
| Scans, USB in/out, clipboard log (C9) | No | Agent → Supabase (+ R2 for any image) | Low | Low |
| Network connections, internet drops (C10) | No | Agent → Supabase | Low | Low |
| Location snapshot every 4 hr (C11) | No | Agent → Supabase | Low | Low |
| Failed Windows sign-ins (C12) | No | Agent reads Windows event log → Supabase | Low | Low |
| Private time pauses capture (C13) | No | The agent | — | Low |
| Speaker sound in live view only (C14) | No | Agent + the live-video relay | Low | Medium — build only if feasible (spike #7) |

### 3.3 Seeing, rules, Work, billing, reports, security

| Group | Native? | Tool | Risk |
|---|---|---|---|
| All Monitoring screens: timelines, screenshot scrub, day replay, boards, targets, profiles, anomalies (D1–D22) | Yes | Vercel + Supabase; media from R2 | Low |
| **Live view — real video** (D5, D6) | No | **Cloudflare (WebRTC relay + TURN)** | **High — spike #1** |
| Rules and alerts, blocking, approvals (E1–E9) | Yes (enforced on the PC by the agent) | Agent + Supabase; email via Zoho CPaaS | Low |
| Flexible rule **scope** (org / location / Areas / one counter / a counter across several locations / named people / team), rule **validity** (valid-till-date / indefinite / conditional), and rule **actions** (capture location now, one screenshot, screenshots for X minutes, screen record, notify a chosen user or manager, notify the employee in Interactive mode) | Yes | Agent + Supabase | Low — no new tool; most complex screen, design in Stage 4 |
| Alert emails + daily digest (E5) | Yes | **Zoho CPaaS** | Low |
| Work: projects, tasks, views, templates, timesheets, org chart (F1–F15) | Yes | Vercel + Supabase | Low |
| Task timer, task-vs-activity check (G1–G9) | Yes | Agent + Supabase | Low |
| Billing V1: clients, rates, budgets (H1–H3) | Yes | Supabase | Low |
| Reports, scheduled emails, scorecards; download Excel/PDF (I1–I3) | Yes | Vercel builds the file; Zoho CPaaS emails it | Low |
| Full company data export (A10) | Partly | Background job on Vercel → zip on R2 → link | Low — large export runs as a job, not in one web request |
| Sign-in, 2-factor, audit trail, retention auto-delete (J1–J10) | Yes | Supabase | Low |
| AI connector (MCP) per role (J8) | Yes | Supabase + Vercel; the customer brings their own AI | Low — no AI cost to us |

**Nothing is a flat "No" that stays a No.** Every "No" is covered by the agent, by R2, by Windows' own OCR, or by Cloudflare.

---

## 4. The antivirus problem (read this)

[Certain] Microsoft publishes the rules its built-in antivirus (Defender) uses to decide what is "unwanted software". One rule: software that records activity *should not have an option that hides its activity*, and software *should not hide or disguise its presence* ([Microsoft criteria](https://learn.microsoft.com/en-us/defender-xdr/criteria)). Background mode and hiding from the Programs list (Q-11) are exactly those behaviours.

[Likely] So on a customer's PC, Defender or another antivirus may warn on, quarantine or delete the DayDesk agent. [Certain] This is not unique to us — the competitor the brief names publishes antivirus-exclusion guides for its own agent ([their exclusion list](https://www.timechamp.io/exclusion-exceptions-list)), which proves an established, signed product still gets flagged.

**The supportable way to handle it** (not concealment — concealment is what gets a product classed as unwanted in the first place, and makes flagging worse):

1. **Sign the agent** with a proper certificate (§5.6). A signed, known publisher is flagged far less.
2. **The customer's own IT adds DayDesk to their antivirus allow-list** during rollout — a standard, documented setup step.
3. **Keep Background mode "quiet" (no icon, no pop-up) but do not hide it from the Programs list.** [Likely recommendation] Hiding from Programs earns the most antivirus trouble for the least real gain. **Q-11 becomes a "No" unless spike #4 shows otherwise.**

**The limit this creates, recorded:** the allow-list step needs someone with control of the PC to act. [Certain] That works on **Company-owned** PCs (the customer's IT controls them). On **Employee-owned (BYOD)** PCs the person may refuse the allow-list, in which case antivirus may keep removing the agent and monitoring simply won't run there. This is a real boundary of the product, not a bug.

---

## 5. What each tool costs, and the cost per PC

**Conversion used:** US$1 = ₹85 (state of Dec 2026; refresh at purchase).
**Cost basis (Round 1, accepted):** company default **one screenshot every 5 minutes**, **1.3 screens per PC**, each image **~150 KB**, **3-year** screenshot retention. Working day ~9 hours, ~22 working days a month. Checked at **10 customers × 30 PCs (300 PCs)** and **100 customers × 30 PCs (3,000 PCs)**.

### 5.1 The storage sum (the number that matters)

- New screenshots per PC per month: 12/hr × 9 hr × 22 days × 1.3 screens × 150 KB ≈ **460 MB/PC/month**.
- At 3-year retention, storage **builds up** to about **16–17 GB/PC** by year 3 (it starts near zero and climbs).
- Add recordings (triggered, 6-month retention) and printed-page images: round to **~18 GB/PC** at steady state.

| Tool | What it does | Price | Cost per PC (year 1, ramping) | Cost per PC (year 3, full) |
|---|---|---|---|---|
| **Cloudflare R2** | All media: screenshots, recordings, page images | $0.0185/GB-month storage; **egress (sending to a browser) is FREE**; reads/writes a few rupees per million ([R2 pricing](https://developers.cloudflare.com/r2/pricing/)) | ~**₹8–12** | ~**₹28–30** |
| **Supabase (Pro, Mumbai)** | Database, sign-in, activity rows, indexes | From $25/project/month; DB $0.125/GB over 8 GB; **egress matters only for data we serve from here — media is on R2, so low** ([Supabase pricing](https://supabase.com/pricing)) | ~**₹8–12** | ~**₹10–15** |
| **Vercel (Pro)** | Hosts both sites + the console | ~$20/member/month + usage | ~**₹3–5** | ~**₹3–5** |
| **Zoho CPaaS** (formerly ZeptoMail) | Alert + digest + report emails | Prepaid credits of 10,000 emails, first one free, each valid 6 months ([Zoho pricing](https://www.zoho.com/cpaas/pricing.html)). About ₹150 a credit [per a review site](https://reachkit.ai/directory/tools/zeptomail), not confirmed on Zoho's page | ~**₹1–2** | ~**₹1–2** |
| **Cloudflare TURN** | Carries live video when a direct link fails | $0.05/GB; **first 1,000 GB/month free** ([TURN FAQ](https://developers.cloudflare.com/realtime/turn/faq/)) | ~**₹0** (inside free tier) | ~**₹0–3** |
| **Sentry (Team)** | Error tracking | ~$26/month, flat | <**₹1** | <**₹1** |
| **Windows OCR** | Reads screen text on the PC | **Free** (built into Windows) | **₹0** | **₹0** |
| **Total infra per PC** | | | **~₹20–30** | **~₹45–55** |

### 5.2 The verdict against the price

| | Per PC per month |
|---|---|
| Price charged | **₹750** |
| Infra cost, year 1 (storage still filling) | ~₹20–30 (**3–4%**) |
| Infra cost, year 3 (3 years of screenshots stored) | ~₹45–55 (**6–7%**) |

[Likely] **The ₹750 price holds with a very wide margin**, even at the 1-minute screenshot setting (which multiplies screenshot storage ~5×, pushing storage toward ~₹140/PC at year 3 — still under 20% of price). The default of 5 minutes keeps it comfortable.

**Work-user price (₹150):** Work is database rows only (tasks, projects, timesheets) — no media. Infra per Work user is **under ₹5/month**. The ₹150 price is almost all margin.

**Two things to watch (not blockers):**
1. **Supabase database compute.** At 3,000 PCs the activity-row volume may need a bigger Supabase compute add-on. [Guessing] This is tens of dollars a month across thousands of PCs — pennies per PC — but confirm the compute tier when the first large customer loads data.
2. **The 1-minute setting.** If many customers choose 1-minute screenshots at 5-year retention, storage per PC rises a lot. The console already shows storage per customer; keep an eye on it. The flat price absorbs it, but margin narrows.

---

### 5.3 Why OCR must run on the PC, not in the cloud

[Certain] Google's cloud OCR costs $1.50 per 1,000 images after the first 1,000 a month ([Google Cloud Vision pricing](https://cloud.google.com/vision/pricing)). At the 5-minute default a PC makes about 3,080 screenshots a month, so cloud OCR would cost about **$4.60, roughly ₹390 per PC per month**: more than half the ₹750 price. So OCR stays in V1 only if it runs free on the PC (spike #5). Other cloud OCR services are in the same price range [Likely].

## 6. The spikes (test builds to run before the real build)

Each spike is run in Claude Code, in its own `spikes/<name>` folder, as the smallest end-to-end version, then thrown away. Each ends in **PASS** or **FAIL**. A FAIL means change the tool or cut the feature and update the PRD.

| # | Name | What it must prove | Needs | Status |
|---|---|---|---|---|
| **1** | **Live video from a background service** | A protected Windows service can capture the screen as live video and a manager sees it in a browser through Cloudflare (WebRTC + TURN). Measure bandwidth per 5-minute view. Also prove switching between two monitors on one PC mid-stream. Also prove keyword-triggered recording: read the front window's text every few seconds and fire a recording rule within ~5 seconds, on a 5-year-old PC; test a short rolling buffer to catch the seconds before the keyword. Scope (owner, 21 Dec 2026): real video for **one PC at a time**; the 4-at-once grid shows a fresh screenshot of each PC every 2 to 3 seconds, and clicking a tile opens it as live video. | Cloudflare account; 1 test PC + another PC/browser to watch from | **To run** |
| **2** | **Background agent vs antivirus** | Part A now, **unsigned**: the agent installs and keeps running on a clean Windows 10 and a clean Windows 11 with Defender on; record exactly what Defender does; test the IT allow-list step. Part B just before the pilot, **signed**: repeat and compare. | Clean Win10 PC; clean Win11 PC; certificate for part B only | **To run** |
| **3** | **Per-Windows-account capture** | On a Multi-user PC (2 Windows accounts), capture can be limited to chosen accounts only; the other account is never captured. List which features are machine-wide and **cannot** be limited (USB, network, location, print, failed sign-ins) — those switch off on Employee-owned PCs (closes Q-15). | 1 PC with 2 Windows accounts | **To run** |
| **4** | **Hide from the Programs list** | Whether Background mode can stay out of the Programs list **without** making antivirus worse. Expected result: not worth it — recommend showing in Programs (closes Q-11). | Clean Win10/Win11 with Defender | **To run** |
| **5** | **Windows built-in OCR** | The older Windows OCR (`Windows.Media.Ocr`, works on every Windows 10/11 PC) reads screen text well enough to search and to fire word-rules. **Pass mark:** on 50 real office screenshots (normal, small text, dark mode, spreadsheets), at least 90% of words read correctly on normal text, and under 1 second of processor time per screenshot on a 5-year-old office PC. The newer, more accurate Windows text recognition runs only on PCs with an NPU (a built-in AI chip) ([Microsoft](https://learn.microsoft.com/windows/ai/apis/text-recognition)), so it is used only where present. Confirms **no cloud AI is needed** for V1 (closes Q-9). If it FAILS: screen text is labelled "best effort" or OCR moves to V2; cloud OCR is not an option (see §5.3). | 1 old + 1 new test PC | **To run** |
| **6** | **Offline store, resync, self-update, tamper-restart** | The agent buffers 7 days offline (encrypted), resends on reconnect, restarts if killed, and updates itself staged to a few PCs first. | 1 test PC (toggle its network) | **To run** |
| **7** | **Speaker sound in live view** | PC speaker audio can be carried into live view only (never recordings, never the mic), muted by default. Build C14 only if this PASSES and bandwidth is cheap; otherwise drop it. | Runs with spike #1 | **To run** |

**Spike prompt for Claude Code (paste per spike):**
> Throwaway spike, not production code. Work only in `spikes/<feature>`. Prove that `<feature>` works with `<tool>`, as the smallest end-to-end version. Report in plain English: PASS or FAIL, what worked, limits seen, monthly-cost implications, design changes needed. Touch nothing else.

**Order:** run **#2, #3, #5** first — they decide whether the core monitoring product is even shippable. Then **#1 and #7** (live view). Then **#6** (plumbing). Buy the code-signing certificate (§7) only **just before the pilot** (order by early March 2027, because the issuer's company check can take 1 to 2 weeks). Spikes and alpha testing on your own PCs run unsigned.

> Low-risk items folded into the normal agent build, **no spike**: typing-speed/WPM maths, "someone else on this PC" pattern alert (D18), failed-sign-in reading (C12), clock-drift check, hardware inventory.

---

## 7. Accounts, certificates and legal steps before launch

| Item | What it is | Who sets it up | When |
|---|---|---|---|
| **Windows code-signing certificate** | The digital stamp that tells Windows and antivirus who made the agent. **OV** (organisation-validated: the issuer checks the company is real). Choose an issuer that signs in the cloud, so there is no USB key to lose. | **The owner** (in the owning company's registered legal name — the owner-rule exception, on the certificate only). Not Claude. | Just before the pilot: order by early March 2027. Not needed for spikes or alpha |
| **Cloudflare account** | For R2 (file storage) and TURN (live-video relay) | The owner | Before spike #1 |
| **Supabase production project (Mumbai)** | A **separate** production project, not shared with previews, with point-in-time restore on from day one | The owner | Before build. **DayDesk is new — set this up correctly now.** |
| **Vercel Pro team** | Hosting for both sites and the console | The owner | Before build |
| **Zoho CPaaS domain verification and account review** | Proves daydesk.in may send email (DKIM and CNAME records); Zoho reviews the account before credits can be bought | The owner | Before alert emails work |
| **daydesk.in domain** | The product's address (open question Q-3) | The owner | Stage 4 |
| **Razorpay** | **Not needed** — DayDesk has no in-app payments; subscription invoicing is done outside the product | — | — |

**[NN] note — no new conflicts.** The owner-rule exception for the certificate was already decided (PRD decisions, 21 Dec 2026). Microsoft's cheap signing service (Artifact Signing) is **not** an option: [Likely] its latest public answer still limits new sign-ups to US- and Canada-based organisations with no date for others ([Microsoft Q&A, Oct 2025](https://learn.microsoft.com/en-us/answers/questions/2243504/trusted-signing-for-other-countries)). So a paid OV certificate from a normal issuer is the route.

---

### 7.1 Owner decision: unsigned for the pilot (21 Dec 2026)

The owner decided not to buy the code-signing certificate for now. DayDesk runs **unsigned** for the spikes, alpha and the pilot.

[Likely] It still works, with these rules for Claude Code:
1. **No kernel driver** anywhere in the agent. Windows refuses to load an unsigned kernel driver; an ordinary unsigned Windows service and program run fine.
2. **Install shows a Windows SmartScreen warning** ("Windows protected your PC"). The installer clicks *More info → Run anyway*. Write this into the setup guide.
3. **Microsoft Defender is built into Windows 10 and 11 and is on by default** when no other antivirus is installed. So "no antivirus" still means Defender is running. The setup guide adds one step: an admin adds the DayDesk folder to Defender's exclusions on each PC (free, 1 minute). Spike #2 part A tests exactly this.
4. **Self-update checks its own fingerprint.** Without a certificate, the agent must verify every update file against a fingerprint published by the DayDesk server before installing it, so nobody can slip in a fake update.

**Revisit when:** the first paying customer after the pilot signs, or any customer's IT refuses unsigned software. One 30-PC customer pays ₹22,500 a month, so the certificate pays for itself in under two months.

## 8. Keys (names only — never values)

Per standard §11, keys are referred to by name; the owner adds the real values, never Claude.

| Key name | For | Lives in |
|---|---|---|
| `CLOUDFLARE_R2_ACCESS_KEY_ID` / `CLOUDFLARE_R2_SECRET_ACCESS_KEY` | Writing and reading media on R2 | Vercel + Supabase env |
| `CLOUDFLARE_TURN_TOKEN_ID` / `CLOUDFLARE_TURN_API_TOKEN` | Live-video relay credentials | Vercel env |
| `ZOHO_CPAAS_EMAIL_KEY` | Sending email | Vercel env |
| `SENTRY_DSN` | Error tracking | Vercel env + agent build |
| Supabase URL + keys | Database and sign-in (standard names) | Vercel env |
| Code-signing certificate + its key | Signing the agent | A secure signing service / password manager — **not** an app env variable |

---

## 9. Spend above ₹50,000

**None.** The only item near the line is the **code-signing certificate (~₹25,000–₹40,000 a year)**. It **replaces nothing** but it **unlocks the whole product** — an unsigned agent is flagged and blocked by Windows and antivirus, so without it the product can't install cleanly on a customer's PC. All other tools are usage-priced and sit far below ₹50,000 a year at this scale. Real certificate quotes will be added when spike #2 confirms the product is going ahead.

---

## 10. Gate check

| Gate item | Status |
|---|---|
| Every **Must** feature has a tool | **MET** — every Must maps to the stack + the agent + R2 + Cloudflare + Windows OCR (§3) |
| Every red flag has a spike | **MET on paper** — spikes #1–#7 defined (§6); **spikes not yet run** |
| Every spike marked PASS | **MET** — owner reported all 7 spikes PASS, 22 Dec 2026 |
| Cost per tenant known vs price | **MET** — ~₹20–55/PC/month vs ₹750; Work ~₹5 vs ₹150 (§5) |

**Gate: READY** — tool map complete, costs pass, and all seven spikes reported PASS by the owner on 22 Dec 2026. (Owner to paste the detailed spike reports so the machine-wide signal list from spike #3 and the Defender behaviour from spike #2 feed the architecture stage.)

---

```
=== STUDIO SUMMARY → PRODUCT ASSISTANT ===
Product: DayDesk (DD)
Thread: DayDesk · Feasibility
Date: 21 Dec 2026
Stage: 3 · Technical Feasibility & POC
Output: 02-tool-map.md · version 1.4 · status Draft
Gate check: Every Must has a tool — MET | Every red flag has a spike — MET (7 spikes) | Every spike PASS — MET (owner reported all PASS 22 Dec 2026) | Cost per tenant known — MET  →  GATE READY
Decisions: 21 Dec 2026 — OWNER: no code-signing certificate for the pilot; DayDesk ships unsigned (no kernel driver, SmartScreen Run-anyway step, per-PC Defender exclusion, self-update verifies server fingerprint); revisit at first paying customer after pilot. | 21 Dec 2026 — OWNER: live video for one PC at a time; 4-grid = screenshots every 2-3s, click to go live; two-monitor PC streams one monitor with a switch (revises D5). | 21 Dec 2026 — OWNER: rules get a flexible scope picker, rule validity (till-date/indefinite/conditional) and rule actions (location/screenshot/X-min screenshots/record/notify user or manager/notify employee) — V1, sent to PRD thread. | 21 Dec 2026 — all media on Cloudflare R2, not Supabase Storage — R2 charges nothing to send files to a browser, Supabase charges ₹7–8/GB; managers view media constantly (closes Q-8) — options rejected: Supabase Storage. | 21 Dec 2026 — OCR uses Windows' built-in on-device OCR, free, no cloud AI in V1 (closes Q-9) — options rejected: cloud AI OCR. | 21 Dec 2026 — EXE installer only, Manual user login only (owner) — options rejected: MSI, Automatic login (parked V2). | 21 Dec 2026 — Background mode stays quiet but is NOT hidden from the Programs list unless spike #4 shows otherwise (pending Q-11) — options rejected: full concealment.
Risks: Antivirus flags/quarantines the background agent — monitoring won't run — sign the agent + customer IT allow-lists it; works on Company-owned PCs, may fail on Employee-owned (spike #2). | Per-account capture may not be limitable on Multi-user/Employee-owned PCs — features switch off there (spike #3, Q-15). | 1-minute screenshots at 5-year retention raise storage cost — margin narrows but price holds; console shows storage per customer. | Supabase compute may need a bigger tier at thousands of PCs — pennies per PC, confirm at first large load.
Open questions: Q-8 — storage supplier/cost — CLOSED (R2). Q-9 — OCR provider — CLOSED (Windows OCR). Q-11 — hide from Programs list — spike #4 (blocks build: no). Q-6 — per-account capture method — spike #3 (blocks build: no). Q-15 — which features limit to one Windows account — spike #3 (blocks build: no). Q-7 — live video tool/cost — tool chosen (Cloudflare), cost passes; spike #1 to prove (blocks build: no). None of Q-1..Q-5, Q-13, Q-14 touched here.
Standard: v8.1 · [NN] conflicts: none new (code-signing owner-rule exception already decided) · [DEFAULT] overrides: none
Tools and costs: Cloudflare R2 — media storage — ~₹28–30/PC/mo at year 3 — spike needed: no (cost only). | Supabase Pro — database/auth — ~₹10–15/PC/mo — no. | Vercel Pro — hosting — ~₹3–5/PC/mo — no. | Resend — email — ~₹1–2/PC/mo — no. | Cloudflare TURN — live-video relay — ~₹0 (1,000 GB/mo free) — spike #1 yes. | Sentry — errors — <₹1/PC/mo — no. | Windows OCR — screen text — ₹0 — spike #5 yes. | Windows agent (C#/.NET) — the program — low — spikes #2,#3,#4,#6 yes. Total ~₹20–30/PC year 1, ~₹45–55/PC year 3 vs ₹750. Work user <₹5 vs ₹150.
Spend above ₹50,000: none — code-signing certificate deferred by owner (unsigned until first paying customer after pilot).
Key names introduced (names only): CLOUDFLARE_R2_ACCESS_KEY_ID, CLOUDFLARE_R2_SECRET_ACCESS_KEY, CLOUDFLARE_TURN_TOKEN_ID, CLOUDFLARE_TURN_API_TOKEN, SENTRY_DSN (RESEND_API_KEY and Supabase keys already in portfolio)
Owner rule: never mention the owning company (exception: owning company's legal name on the code-signing certificate only)
New terms taught: spike (a throwaway test build that proves one risky thing); MSI (an installer an IT team pushes to many PCs at once); OV certificate (organisation-validated code-signing stamp); TURN (a relay server that carries video when a direct link fails); egress (the charge for sending data out to a browser)
v2 ideas parked: MSI installer; Automatic user login (create the person from the PC's system name)
Next step: Stage 5 System Architecture (HLD & LLD) → where: new Studio thread "DayDesk · Architecture" (then Stage 6 Release plan before Claude Code builds)
=== END SUMMARY ===
```
