# docs/02-tool-map.md

Changelog: v1.7 (23 Dec 2026): public edition.

| | |
|---|---|
| Product | DayDesk (DD) |
| Document | Tool map: which tool does each part |
| Version | 1.7 |
| Date | 23 Dec 2026 |
| SaaS standard followed | v8.1 |

> **A spike** is a throwaway test build. It proves one uncertain thing works, then it is thrown away. The real product is not built from it.

---

## 1. The short answer

1. DayDesk is built on Supabase, Vercel, Zoho CPaaS (email), Cloudflare R2 (files) and Sentry (errors), with one tool added: a **live-video relay** (Cloudflare TURN) for live view.
2. All media (screenshots, recordings, printed-page images) goes to **Cloudflare R2**, not Supabase Storage. This closes Q-8.
3. Screen text is read on the device by Windows' own OCR. No cloud AI is used. This closes Q-9.
4. The Windows program is written in C# (.NET).

---

## 2. Parts that needed a test build

| Part | In DayDesk | Tool | Spike |
|---|---|---|---|
| Live video | Live view (D5) | Cloudflare relay | #1 |
| An installed desktop program | The Windows program | C# (.NET) | #2 |
| Capturing only part of a machine | Per Windows account on Multi-user and Employee-owned devices (Q-6, Q-15) | The Windows program | #3 |
| Reading screen text | OCR (C7) | Windows' built-in OCR, on the device | #5 |
| Long or retrying background work, offline use | 7-day offline store, self-update, restart after a stop (B6, B8, B9) | The Windows program | #6 |
| Live audio | Speaker sound in live view (C14) | The relay | #7 |
| Large exports | Full data export (A10) | A background job on Vercel, not one web request | — |

Number 4 is not used.

---

## 3. Feature by feature

"The program" means the DayDesk Windows program.

### 3.1 The Windows program

| What it must do | Tool |
|---|---|
| Run as a protected Windows service, restart if stopped, log tampering (B6) | Windows service in C# (.NET) |
| Background mode, called Quiet mode in the build plan (B5, DC-2) | The program |
| Capture only chosen Windows accounts on Multi-user and Employee-owned devices (B3, Q-6, Q-15) | The program |
| 7-day offline store, encrypted, resend on reconnect (B9) | The program, local encrypted file |
| Self-update, staged to a few devices first (B8) | The program and a file on R2 |
| Uninstall needs approver User ID and email code (B7) | The program, Supabase, Zoho CPaaS |
| Device health: last seen, version, clock drift (B10) | Supabase |
| Hardware inventory (B11) | The program reads it and sends it to Supabase |

### 3.2 What is captured

| What | Tool |
|---|---|
| Worked and idle time, first and last activity (C1) | The program → Supabase |
| Apps and websites with address and time (C2) | The program → Supabase |
| Key-press counts, clicks, mouse minutes, WPM (C3) | The program → Supabase |
| Screenshots, per screen, 1 minute to 4 hours, 4 setting levels (C4, C5) | The program captures; R2 stores; Supabase holds the index |
| Recordings on a rule or from live view (C6) | The program captures; R2 stores |
| Screen text, OCR (C7) | Windows' built-in OCR, on the device |
| Print jobs and an image of every page (C8) | The program captures; R2 stores the image |
| Scans, USB in and out, clipboard log (C9) | The program → Supabase, and R2 for any image |
| Network connections, internet drops (C10) | The program → Supabase |
| Location snapshot every 4 hours (C11) | The program → Supabase |
| Failed Windows sign-ins (C12) | The program reads the Windows event log → Supabase |
| Private time pauses capture (C13) | The program |
| Speaker sound in live view only (C14) | The program and the live-video relay |

### 3.3 Seeing, rules, Work, billing, reports, security

| Group | Tool |
|---|---|
| All Monitoring screens (D1–D22) | Vercel and Supabase; media from R2 |
| Live view, real video (D5, D6) | Cloudflare (WebRTC with a TURN relay) |
| Rules and alerts, blocking, approvals (E1–E9) | The program enforces them on the device; Supabase; email through Zoho CPaaS |
| Rule scope, validity and actions (E1) | The program and Supabase; no other tool |
| Alert emails and daily digest (E5) | Zoho CPaaS |
| Work: projects, tasks, views, templates, timesheets, org chart (F1–F15) | Vercel and Supabase |
| Task timer, task-vs-activity check (G1–G9) | The program and Supabase |
| Billing in version 1: clients, rates, budgets (H1–H3) | Supabase |
| Reports, scheduled emails, scorecards, Excel and PDF (I1–I3) | Vercel builds the file; Zoho CPaaS emails it |
| Full company data export (A10) | Background job on Vercel → zip on R2 → link |
| Sign-in, two-factor, audit trail, retention (J1–J10) | Supabase |
| AI connector (MCP) per role (J8) | Supabase and Vercel; the customer brings their own AI |

---

## 4. Antivirus

The program is visible, code-signed before the pilot and openly added to the customer's allow-list by its own IT team, as a step in the setup guide. It never tries to get past antivirus (06-build-plan.md DC-1, DC-4).

---

## 5. Screenshot sizing

Company default: one screenshot every 5 minutes, each image about 150 KB. The console shows storage used per customer.

---

## 6. The spikes

All were reported as passed on 22 Dec 2026.

| # | Name | What it proves |
|---|---|---|
| 1 | Live video from a background service | A Windows service can capture the screen as live video and a manager sees it in a browser through Cloudflare. One device at a time; switching between two monitors mid-stream. The 4-at-once grid shows a fresh screenshot of each device every 2 to 3 seconds, and clicking a tile opens it as live video. A rule on a word on screen starts a recording within about 5 seconds, with a short rolling buffer for the seconds before it |
| 2 | The program beside antivirus | It installs and keeps running on a clean Windows device with Defender on, with the allow-list step |
| 3 | Per-Windows-account capture | On a multi-user device, capture can be limited to chosen accounts; the other account is never captured. It lists which features are machine-wide and can't be limited. Those switch off on Employee-owned devices (Q-15) |
| 5 | Windows' built-in OCR | `Windows.Media.Ocr`, which works on every Windows 10 and 11 device, reads screen text well enough to search and to fire word rules. **Pass mark:** on 50 office screenshots (normal, small text, dark mode, spreadsheets), at least 90% of words read correctly on normal text, and under 1 second of processor time per screenshot on a 5-year-old office device. The [newer Windows text recognition](https://learn.microsoft.com/windows/ai/apis/text-recognition) runs only on devices with an NPU (a built-in AI chip), so it is used only where present. If it falls short, screen text is labelled "best effort" |
| 6 | Offline store, resync, self-update, restart | The program keeps 7 days offline (encrypted), resends on reconnect, restarts if stopped, and updates itself on a few devices first |
| 7 | Speaker sound in live view | sound of the computer is carried into live view only, never recordings, never the microphone, muted by default |

No spike is needed for typing-speed maths, the "someone else on this device" alert (D18), failed sign-in reading (C12), the clock check or the hardware inventory.

---

## 7. Rules for the Windows program

1. **No kernel driver** anywhere in the program.
2. **Self-update checks a fingerprint.** The program verifies every update file against a fingerprint published by the DayDesk server before installing it.
3. EXE installer only, and people are added by hand, in version 1. An MSI installer and creating people from the device's system name are ideas for version 2.
4. Test versions used before the program is code-signed show a Windows SmartScreen message: choose **More info**, then **Run anyway**.
5. There is no payment gateway. Subscription invoices are handled outside the product.

---

## 8. Keys

Names only, never values. The full list is in 04-architecture.md section 8.
