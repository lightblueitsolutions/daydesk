# docs/04-architecture.md

Changelog: v2.16 (23 Dec 2026): public edition.

| | |
|---|---|
| Product | DayDesk (DD) |
| Document | System Architecture (HLD & LLD) |
| Version | 2.16 |
| Date | 23 Dec 2026 |
| SaaS standard followed | v8.1 (16 Dec 2026) |
| Status | Approved by the owner, 22 Dec 2026 |

**HLD** (high-level design) is the big picture: the parts and how they connect. **LLD** (low-level design) is the detail: tables, rules, keys. Points Claude worked out itself were confirmed by the owner's approval on 22 Dec 2026. Q-numbers point to the owner's answers; § numbers point to the SaaS standard.

---

# PART A: THE SYSTEM

## 1. The two things to be able to explain

### 1.1 How customers are kept apart

1. Every customer has its own **organisation ID**. Every row of customer data carries it.
2. The **database itself** checks that ID on every read. A person signed in to customer A cannot get a row of customer B, even if a screen has a bug. **This stays fast** because it works out who you are **once per request**, not again for every row, and uses an index to go straight to your rows (§6.7, §13.2).
3. Nobody types or picks the ID. For a person it comes from their sign-in. For a device it comes from that device's own device key.
4. Screenshots and recordings sit in a **private** store. A file opens only through a link that lasts about 5 minutes, given after the same check.
5. An automatic test tries to read customer B's data as customer A before every release. If it ever succeeds, the release is blocked.

**In one sentence:** every row and every file carries its customer's ID, and the database checks it on every request, once, not row by row.

### 1.2 Where the keys live

1. **Vercel** holds almost every key: database, file store, live video, email.
2. **GitHub** holds only what it needs to send readable error reports. It holds no database key.
3. **Each device** holds one key of its own, which works for that device only and can be cancelled.
4. **Your password manager** holds the Product ID, your logins and backup codes.
5. **You** add every key. Claude sees names only, never values.

**In one sentence:** the powerful keys are on Vercel, each device has only its own small key, and only you ever paste one.

The full list is in section 8.

---

## 2. HLD: the parts and how they connect

```
 Windows device                      Vercel (Mumbai)                 Supabase (Mumbai)
+----------------+  device key  +--------------------+          +-----------------+
| DayDesk        |------------->| Upload entrance    |--------->| Database        |
| Windows program|              |                    |          | (all rows)      |
+--------+-------+              | monitor.daydesk.in |<-------->| Sign-in         |
         |                      | work.daydesk.in    |          | Live messages   |
         | files                | Product Admin      |          +-----------------+
         v                      | Console            |
+----------------+  short link  +---------+----------+
| Cloudflare R2  |<-----------------------+
| (images, video |                        |
| files)         |                        +--> Zoho CPaaS (email)
+----------------+                        +--> Sentry (errors)

 Live view: Windows device <==== Cloudflare video relay ====> manager's browser
```

| # | Part | What it does | Built with |
|---|---|---|---|
| 1 | Windows program | Records what the customer's settings allow, applies rules, keeps 7 days offline | C# (.NET), a Windows service plus a small helper in each signed-in Windows account |
| 2 | Monitoring site | monitor.daydesk.in | Next.js on Vercel |
| 3 | Work site | work.daydesk.in, same sign-in | Same project |
| 4 | Product Admin Console | product.admin.console.daydesk.in, DayDesk's own team only | Same project, separate sign-in |
| 5 | Upload entrance | The only door the Windows program can use | Server routes in the same project |
| 6 | Database and sign-in | Every row of data, accounts, permissions | Supabase, Mumbai |
| 7 | File store | Screenshots, recordings, page images, exports, program updates | Cloudflare R2, private |
| 8 | Video relay | Carries live view when a direct link isn't possible | Cloudflare TURN |
| 9 | Email | Invitations, codes, alerts, reports | Zoho CPaaS, formerly ZeptoMail (India account) |
| 10 | Error reports | Tells us what broke, with personal data removed | Sentry |

One code repository, one Vercel project, one database.

---

## 3. LLD: how a device connects and sends data

### 3.1 Joining (Q1)

1. The customer's installer carries an **enrolment code**. The Admin can cancel it and issue a new one.
2. On first run the device shows the code to the upload entrance and gets its own **device key**.
3. The key is stored encrypted on the device. The server keeps only a one-way fingerprint (hash), so a leaked database would not reveal keys.
4. The device appears as **Unassigned**. It sends health and tamper events only, until an Admin assigns it.
5. A copied installer therefore gets nobody any data. At worst it adds an unknown device to the Unassigned list.
6. An Admin can cancel one device's key at any time. That device is refused at its next contact.

### 3.2 What a device key can and cannot do

| Can | Cannot |
|---|---|
| Send data for its own device | Read any person's or device's data |
| Fetch its own settings and rules | See another device's settings |
| Get an upload link to its own folder | Open, list or delete files |
| Join a live view it was asked for | Start a live view |

The organisation, device and person on each row are filled in **by the server** from the device key and the device's assignment. If the program sends its own organisation ID, the server ignores it.

### 3.3 Timing (Q8)

| What | How soon it shows |
|---|---|
| Activity (time, apps, websites, counts) | Within 5 minutes |
| Alerts, online or offline, mode and rule changes | Within 1 minute |
| Live view request | A few seconds |
| Screenshots | Within 5 minutes; at once when asked for |

1. The device makes one small check-in each minute: "I'm on, do I have new settings?"
2. Activity goes up in one batch every 5 minutes.
3. A live message channel wakes the device for live view. If the channel is down, the next check-in covers it.
4. Each batch has its own number. Sending the same batch twice saves it once (§1.3).

### 3.4 Offline, updates and removal

1. Offline: up to 7 days kept encrypted. If space runs out, the oldest screenshots go first and activity is kept.
2. Times use server time. A device clock more than 5 minutes wrong is flagged.
3. Updates: 5% of devices first, everyone after a clean day. The device checks each update against a fingerprint from the server before installing.
4. Removal needs an approver's User ID and an emailed code (PRD B7).
5. No kernel driver (a program part that runs inside Windows' core).
6. The program always appears in the Windows Programs list as "DayDesk Device Manager" (`06-build-plan.md` DC-1).

### 3.5 Which Windows accounts are recorded

1. **Company-owned device:** every account, or only the selected ones when it may be used privately too. A shared device of the company has every account monitored.
2. **Employee-owned device:** only the selected work accounts, never all.
   Where only selected accounts are monitored, the other ones are private: never recorded, listed or named.
3. **Safe default:** signals that belong to the whole device (USB, network, location, printing, failed sign-ins) stay **off** on every device with private accounts until spike #3's report shows which can be limited to the work account.
4. **Private time** stops recording on the device itself. Nothing is captured and then hidden.

### 3.6 Waking a device for live view (AD-25)

1. **The wake-up is empty.** The device listens on its own Supabase Realtime channel, whose name is a long random value (32 random bytes) that only the server and that device know. The only message ever sent there is "check in now".
2. On a wake-up, the device does its normal check-in with its **device key**, and collects the real command there. Connection details for live video go through the upload entrance too, never through the channel.
3. So a stranger who somehow learned the name could only make that device check in. The device obeys at most one wake-up every 2 seconds, and nothing private is ever on the channel.
4. The server gives the device its channel name at check-in, and changes it whenever its device key is changed or cancelled. The device connects with the publishable key, which is public by design.
5. This needs "Allow public access" on in Supabase's Realtime settings ([how public and private channels differ](https://supabase.com/docs/guides/realtime/concepts)). **Every other channel in DayDesk is private** and has its own security rule. An automatic test fails if the code opens any other public channel.
6. **Why no signing key:** Supabase accepts a self-made pass only if its key is [registered as a project signing key](https://supabase.com/docs/guides/auth/signing-keys). Such a key can sign a pass for any person, and even for the master role, so it would be a second master key used on every device request. §6.7 [NN] doesn't allow that.

---

## 4. LLD: the tables

**Rule for every customer table:** it has `entity_id` (the customer), `created_at` and `updated_at`. The lists below don't repeat them. Tables marked **P** are product-wide and have no customer ID by design.

### 4.1 Customers and the console

| Table | What it holds |
|---|---|
| `entities` | One row per customer: name, 10-digit Organisation ID, support contact, regional defaults, status, and the date and name of who confirmed the lawful basis for monitoring in writing |
| `subscriptions` | One row per term: plan, start, end, seats for monitored devices, shared devices and Work users, a price for each, status |
| `payments` | Date, amount, currency, reference, status. Never card or bank numbers |
| `usage_events` | Daily totals per customer: devices reporting, storage used, live-view minutes |
| `seat_requests` | Requested, approved or refused seats |
| `support_access` | Each 24-hour support window: who opened it, when it ends |
| `product_identity` **P** | The Product ID, one locked row |
| `platform_admins` **P** | DayDesk's own team, never mixed with customers' users |
| `platform_audit` **P** | Everything done in the console |
| `announcements` **P** | Banners and who sees them |
| `program_versions`, `program_rollouts` **P** | Released versions, fingerprints, rollout share |
| `retired_org_ids`, `retired_user_numbers`, `retired_device_ids` **P** | Numbers never to be reused |

### 4.2 People, places and permissions

| Table | What it holds |
|---|---|
| `locations` | Branches: name, short name, Location ID, contacts, time zone |
| `areas` | Departments or counters inside a location |
| `teams`, `team_members` | Groups with a manager; can span locations |
| `users` | Every person: 8-digit User ID, name, employee ID, role, home location, Area, monitoring mode, "has Work login", "is monitored", "task check on", `last_active_at` |
| `user_logins` | Username and email, only for people who sign in |
| `roles`, `role_permissions` | Role Master: what each role can do, default mode, two-factor, AI setting |
| `scope_sets`, `scope_items` | The shared picker: locations, Areas, teams, people, exclusions. Used by viewing scope **and** rules |
| `sessions`, `two_factor_methods`, `backup_codes`, `sign_in_codes`, `invitations` | Sign-in. Codes stored as fingerprints only |
| `terminology` | The customer's own words |
| `approver_settings` | Who approves what |

`users` and `user_logins` are separate because monitored-only people have no email (PRD section 2).

### 4.3 Devices

| Table | What it holds |
|---|---|
| `devices` | Name, type, description, use, ownership, person, location, Area, seat status, last seen, version, clock difference |
| `device_accounts` | Windows accounts tied to people on multi-user devices, and the selected accounts where only those are monitored |
| `device_assignments` | Who had the device and from when to when, so past data stays with the right person |
| `enrolment_codes`, `device_keys` | Fingerprints, issued, cancelled, last used |
| `device_hardware` | The kind of device, its UUID, processor, memory, disks, displays, and when they changed |
| `app.machines` | The permanent device ID of each device and fingerprints of its parts, so that it is known again after a new install |
| `uninstall_requests` | Attempts, approver, result |

### 4.4 Captured data

Tables marked **M** are kept in **monthly slices** (partitions: one table stored as a drawer per month), because they grow fastest.

| Table | What it holds |
|---|---|
| `activity_minutes` **M** | Per minute: worked or idle, key-press count, click count, mouse-active. Never which keys |
| `app_usage` **M** | App or website, start, end |
| `daily_summaries` | One row per person or device per day, ready-made for screens and reports |
| `screenshots` **M** | Time, screen number, file location, blurred or not, screen text |
| `recordings` | Start, length, what triggered it, file location |
| `print_jobs`, `print_pages`, `scan_events` | Details and file locations |
| `usb_events`, `network_events`, `location_snapshots`, `failed_signins` | One row per event |
| `clipboard_events` | Only if the company switch is on |
| `private_time` | Start and end only |
| `live_view_sessions` | Who watched which device, when, how long, sound on or off |

1. Each row carries the device and, except on shared devices, the person **as they were at that moment**.
2. The image or video itself is never in the database, only its location.
3. Slices are by month for all customers together, because each customer chooses its own retention.

### 4.5 Rules and alerts

| Table | What it holds |
|---|---|
| `rules` | Type, conditions, scope, validity, time window, actions |
| `alert_rules`, `alerts`, `alert_disputes` | What to warn about, what fired, what was disputed |
| `alert_silences` | "Silence alerts for today" per location |
| `productivity_groups`, `productivity_items` | Apps, sites, kinds of sites and parts of names marked productive, unproductive or neutral, on the company's list or a profile. Each has the first and the last day it counts for |
| `productivity_profiles`, `productivity_profile_people` | Profiles, with a scope like a rule's that can hold devices too. The second table is from before 26 December 2026: it is kept and no longer read |
| `capture_settings` | One row per level: company, location, role, person or device |
| `shifts`, `break_policies`, `lunch_windows`, `targets` | Working hours, breaks, the learned lunch hour of each place, expected hours and task targets |
| `anomaly_flags`, `risk_scores` | Items for a person to review. Nothing is deducted automatically |
| `retention_settings` | How long each data type is kept |

### 4.6 Work

| Table | What it holds |
|---|---|
| `projects`, `boards`, `tasks` | Work items; subtasks are tasks with a parent |
| `task_comments`, `task_watchers`, `task_files`, `task_labels`, `task_dependencies`, `task_history` | What hangs off a task |
| `custom_fields`, `custom_values`, `task_types`, `skills`, `saved_views` | Customer's own set-up |
| `templates`, `recurrences`, `checklists` | Ready-made and repeating work |
| `expected_apps` | Apps expected on a project or task |
| `timer_entries` | Start, pause, stop. The database allows only one running timer per person |
| `task_checks` | Result of comparing task time with activity, and "accept once" decisions |
| `timesheets`, `timesheet_lines`, `self_reports` | Submitted time and daily reports |
| `clients`, `rates`, `exchange_rates`, `budgets` | Billing basics |

### 4.7 Shared

| Table | What it holds |
|---|---|
| `audit_log` | Who did what, when, before and after. Add only |
| `notifications`, `message_templates`, `notification_settings` | Bell; one wording per event per channel; on or off switches |
| `push_subscriptions` | Browsers a person has allowed to receive push |
| `message_log` | Each email, push or SMS: event, channel, sent or failed. No message content |
| `email_recipients` | Who gets a rule's email or a scheduled report: a user or an outside address |
| `report_schedules`, `export_jobs`, `import_jobs` | Background work |
| `ai_connections`, `ai_activity` | AI connector (§22): each connected assistant, and everything that it did. Its keys, codes and apps are in the private schema |

### 4.8 How they connect

```
entities --> locations --> areas --> devices --> device_keys
    |                                 |
    +--> users --> teams              +--> captured data (device + person)
    |      |
    |      +--> tasks --> timer_entries --> task_checks <-- app_usage
    +--> roles
    +--> subscriptions --> payments
```

---

## 5. LLD: security rules

### 5.1 Four checks, every time

| # | Check | Plain English | Technical version |
|---|---|---|---|
| 1 | Customer | Only your own company's rows exist for you | `entity_id = (select app.my_entity_id())` |
| 2 | Role | Your role must allow it | `(select app.can('screenshots.view'))` |
| 3 | Scope | It must be in your teams **or** your viewing scope, minus exclusions | `device_id = any((select app.my_device_ids()))` |
| 4 | Two-factor | If your role needs it, you must have done it | session has a second step |

Each is worked out **once per request**, not once per row (§13.2). Each table is created with its rules in the same step (§6.7).

### 5.2 Rules per table group, per role

"Scope" means their teams or viewing scope. "★" means off until a Super Admin switches it on for that role. "—" means the database returns nothing.

| Table group | Super Admin | Admin | Manager | Employee | View Only |
|---|---|---|---|---|---|
| Company, retention | Read, change | Read; retention ★ | — | — | — |
| Subscription, payments | Read | — | — | — | — |
| Locations, Areas, teams, users | Read, change | Read, change | Read in scope | Own row | Read in scope |
| Roles | Read, change | Read, change, never above own rights | — | — | — |
| Devices, hardware, network | Read, change | Read, change | Read in scope | — | Read in scope |
| Device keys, enrolment codes | Cancel or reissue; value never shown | Same | — | — | — |
| Activity, apps, input counts | Read | Read | Read in scope | — | Read in scope |
| Daily summaries | Read | Read | Read in scope | Own, Interactive mode only | Read in scope |
| Screenshots, recordings, screen text, page images, clipboard | Read | ★ | ★ in scope | — | — |
| Live view | Start | ★ | ★ in scope | — | — |
| Live view history | Read | Read, in the audit trail | — | — | — |
| Rules, alert rules, productivity groups | Read, change | Read, change | Read | — | Read |
| Alerts, disputes | Read, decide | Read, decide | Read, decide in scope | Own, Interactive only; may dispute | Read in scope |
| Projects, tasks | Read, change | Read, change | Read, change for team | Own and assigned | Read in scope |
| Timer entries | Own timer; read all | Own timer; read all | Own timer; read in scope | Own | Read in scope |
| Task checks | Read, decide | Read, decide | Read, decide in scope | — | Read in scope |
| Clients, rates | Read, change | Read, change | — | — | Read |
| Budgets | Read, change | Read, change | Read, own team's projects | — | Read |
| Audit trail | Read | Read | — | — | — |

### 5.3 Writing data

1. Nobody writes to a table directly. Every change goes through one checked database function that tests permission, saves, and writes the audit row together (§1.7). If one part fails, nothing is saved.
2. No function deletes captured data for a person, not even a Super Admin. Only the nightly retention job does.
3. Nobody can change their own monitoring settings.
4. The Windows program writes through its own function, which checks the device key inside the database. It never uses the master key.

### 5.4 Files

1. The R2 store is private. No file has a public address.
2. File path: customer / device / month / random name.
3. Opening one: ask the server → the four checks → a link to that one file, valid about 5 minutes (Q3).
4. A link can be used by anyone holding it until it expires. That's why it is short, and why every media export is logged.
5. **Blur:** the blurred copy replaces the original, which is then removed. The reason is logged.
6. The key that can delete files is used only by the retention, blur and export clean-up jobs.

### 5.5 Live view

1. Manager presses Live → four checks → limit of 25 per customer checked → session written to the audit trail → device asked to start.
2. The relay gets a password that lasts minutes and works for that one session.
3. The video is encrypted between the device and the browser. DayDesk stores nothing unless Record is pressed.
4. It ends at 5 minutes unless the manager confirms at 4.5.

---

## 6. LLD: sign-in, invitations and roles

1. **No public sign-up.** The Product Admin creates a customer, its Super Admin, first location and subscription in one step.
2. **Invitation:** emailed link, one use, 7 days (§5.2). Sent by Zoho CPaaS.
3. **Sign in** with email or username and password, or an emailed code. One sign-in covers both sites.
4. **Two-factor** is on by default for Super Admins and any role with sensitive rights (PRD J2). Methods: authenticator app or email code.
5. **Locks:** 5 wrong tries in 10 minutes locks for 15 minutes. The owner is emailed after 3.
6. **Roles** come from Role Master. Five defaults: Super Admin, Admin, Manager, Employee, View Only. Super Admin can't be edited.
7. There is always at least one active Super Admin.
8. **Leaving:** deactivating a person ends their sessions, timer and AI connections at once.
9. **Sign-in screens the prototype lacks** (forgot password, two-factor set-up, backup codes, sessions, automatic sign-out, Super Admin handover and others) are listed in `03-screens.md` section 15 and are part of the build.
10. All email goes through one sender. Supabase's own sign-in emails are passed to it too, so there is one email key.

### 6.1 How email is sent (AD-23)

1. **One sender part** sends everything. Supabase's Send Email Hook stays on and passes its emails to it; Supabase's own SMTP stays off. No screen calls Zoho directly.
2. **Call Zoho's web address directly; don't use its SDK** (ready-made code). The [Node.js SDK](https://github.com/zoho/zoho-cpaas-node) is new and doesn't document an India address for email.
3. **Address:** `EMAIL_API_URL`. The account is in India, and Zoho's docs give [cpaas.zoho.in for India](https://www.zoho.com/cpaas/help/api/multiple-data-centers.html) with [/v1.1/email](https://www.zoho.com/cpaas/help/api/email-sending.html) for sending. Older Zoho pages use a zeptomail address. Copy the one shown on the agent's API page; if the two differ, that page wins.
4. **Key:** `ZOHO_CPAAS_EMAIL_KEY` is the send token of DayDesk's own agent (Zoho's name for a sending group). It can only send email.
5. **Domain:** Zoho asks for [a DKIM record and a CNAME record](https://www.zoho.com/zeptomail/help/domains.html), and says SPF isn't needed because the CNAME covers it. Add a DMARC record too (§11.6). No real email before the domain shows as verified.
6. **Open and click tracking stays off,** so sign-in links aren't rewritten.
7. **Codes must never be crowded out.** Zoho sets a [daily limit per agent](https://www.zoho.com/zeptomail/help/email-limits.html) and refuses everything above it. After the review of the account Zoho's pages name none unless one is set for the agent, so DayDesk has a limit of its own (`daily_emails`, runbook.md). DayDesk counts its own sends and holds back alerts, digests and reports at 80% of that limit, keeping the rest for codes, invitations and security emails. Held emails go out the next day; in-app messages are never held.
8. **Top-up:** the owner turns on automatic top-up before the pilot.
9. **If sending breaks:** retried once, then the user sees "We couldn't send the email, try again", and Sentry gets it without the address. By hand only, Supabase SMTP can be switched on with a new token and the SMTP details on the agent's page, then switched off and the token cancelled.
10. **Until the email account is ready,** the build carries on: automatic tests use a stand-in that records each email instead of sending it. Anything that needs a real email (invitations, codes, resets) is marked "not yet tested with real email" in `docs/progress.md`, and is tested to Gmail and Outlook before go-live. Codes are never shown on screen or written to logs instead.
11. **Backup:** if Zoho won't accept daydesk.in, Resend takes its place. Only the sender part, the key and the DNS records change.

---

## 7. Product Admin Console (§24)

1. **Address:** product.admin.console.daydesk.in. It answers nowhere else, and customer pages don't open there.
2. **Sign-in:** email + Product ID + password, then authenticator code, then emailed code. No shortcuts.
3. Its accounts, session and activity log are separate from customers'.
4. **Plain on purpose:** no logo, colours or icons.

| Page | Shows |
|---|---|
| Customers | Exactly the §24.6 columns: name, Organisation ID, status, plan, term, end date, payments, subscriber since |
| Usage (exception, Q7) | Totals only: seats used and paid, devices reporting, storage, live-view hours, program versions. No names, no activity |
| Actions | Create customer, approve seats, record payment, lock or unlock, publish banner, pause a program rollout, set the list prices (monitored device, shared device, Work user) and the lowest custom prices (empty at first: no warning; an empty price for shared devices is the one for monitored devices) |
| Console activity | Who did what in the console |

5. Every action needs a fresh second step within the last 5 minutes.
6. **Opening customer media** needs that customer's 24-hour support access. It is checked in the database and shows in the customer's audit trail. Live view is never available to the console.

---

## 8. Secrets plan (names only)

| Key name | What it's for | Lives in | Who adds it |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Database address. Public by design | Vercel | The owner |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Lets browsers ask the database; the rules decide the answer. Public by design | Vercel | The owner |
| `SUPABASE_SECRET_KEY` | **The master key: skips the rules.** Background jobs only | Vercel, production only | Added by Supabase's Vercel connection |
| `CLOUDFLARE_R2_ACCESS_KEY_ID`, `CLOUDFLARE_R2_SECRET_ACCESS_KEY` | Make upload and view links | Vercel, production only | The owner |
| `CLOUDFLARE_R2_CLEANUP_ACCESS_KEY_ID`, `CLOUDFLARE_R2_CLEANUP_SECRET_ACCESS_KEY` | Delete expired files. Clean-up jobs only | Vercel, production only | The owner |
| `CLOUDFLARE_ACCOUNT_ID` | Tells the app which Cloudflare account to use. Not secret | Vercel, production only | The owner |
| `CLOUDFLARE_R2_BUCKET` | Name of the one file bucket: `daydesk`. Not secret | Vercel, production only | The owner |
| `CLOUDFLARE_TURN_TOKEN_ID`, `CLOUDFLARE_TURN_API_TOKEN` | Make short passwords for live video | Vercel, production only | The owner |
| `NEXT_PUBLIC_CLOUDFLARE_TURNSTILE_SITE_KEY` | Shows Cloudflare's check for robots at the two sign-ins. Public by design | Vercel, production only | The owner |
| `CLOUDFLARE_TURNSTILE_SECRET_KEY` | Asks Cloudflare whether that check was passed. The check is on when both keys are there | Vercel, production only | The owner |
| `ZOHO_CPAAS_EMAIL_KEY` | Send email. DayDesk's own agent only | Vercel, production and preview | The owner |
| `EMAIL_API_URL` | Zoho's sending address for India. Not secret | Vercel, production and preview | The owner |
| `EMAIL_FROM` | The sender name and address people see. Not secret | Vercel, production and preview | The owner |
| `SEND_EMAIL_HOOK_SECRET` | Proves a request came from Supabase sign-in | Vercel and Supabase | The owner |
| `TOTP_ENCRYPTION_KEY` | Encrypts authenticator secrets. Format: 32 random bytes, base64 | Vercel, production only | The owner |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Browser push. Public by design | Vercel | The owner |
| `VAPID_PRIVATE_KEY` | Signs browser push messages | Vercel, production only | The owner |
| `SMS_PROVIDER_API_KEY` | Later: SMS, once a provider is chosen | Vercel, production only | The owner |
| `CRON_SECRET` | Lets only the scheduler start jobs. Format: 32 random bytes, hex | Vercel, production only | The owner |
| `SENTRY_DSN` | Where server and Windows program errors go. Not secret | Vercel, production and preview; the Windows program | The owner |
| `NEXT_PUBLIC_SENTRY_DSN` | Where browser errors go. Public by design | Vercel, production and preview | The owner |
| `SENTRY_AUTH_TOKEN` | Readable error reports | Vercel, production and preview; GitHub secrets only if a check needs it | The owner |
| `SENTRY_READ_TOKEN` | Reads the live site's errors, so that Claude can mend them. It may read only | GitHub secrets | The owner |
| `CLAUDE_CODE_OAUTH_TOKEN` or `ANTHROPIC_API_KEY` | Lets Claude write those changes on GitHub. The first uses the owner's subscription, the second is paid by use | GitHub secrets | The owner |
| Device key (one per device) | Proves which device is sending | That device, encrypted; fingerprint in the database | Made automatically |
| Product ID | Console sign-in | Password manager; database. Never GitHub | Made once, saved by the owner |
| Code-signing certificate | Later: signs the installer | The signing service | The owner, before the pilot (DC-4) |

1. No key goes in GitHub files, chat, screenshots or the Windows installer. The installer holds only the enrolment code.
2. If a key is ever exposed, replace it that day. Deleting the message isn't enough.
3. When you add a key on Vercel, tick only the environment in the table.
4. `SUPABASE_ACCESS_TOKEN` and `SUPABASE_DB_PASSWORD` are **not needed**: Supabase applies database changes itself (section 9, rule 4), and the tests use a temporary database. Supabase's Vercel connection may also add older names such as `SUPABASE_SERVICE_ROLE_KEY`; the code never reads them.
5. **Naming:** a key for an outside service starts with the vendor's name on Vercel. The token inside the vendor's account is named product-purpose, with a separate token for each purpose.

---

## 9. Environments: one database (Q4, owner's order)

| Environment | Database | Files | Purpose |
|---|---|---|---|
| **Automatic tests** | A temporary copy GitHub makes and deletes within minutes, fake data only | None | Every test, including ones that wipe data |
| **Preview link** | The production database, as **Demo Exports Private Limited** only | None | Look at a change before it goes live |
| **Production** | The production database | The one bucket, `daydesk`, private | Customers |

There is no staging database, by the owner's decision (AD-05).

**Rules:**
1. Preview links refuse sign-in to any customer except Demo Exports, and never hold the master key.
2. The Windows program can't connect to a preview link.
3. Every database change first runs on the temporary copy with all tests passing. **GitHub's automatic checks do this, not Supabase.** With "Automatic branching" off, Supabase tests nothing before a merge, so the main branch must refuse any merge whose checks haven't passed.
4. **One route to production:** Supabase's GitHub connection, with "Deploy to production" on, [applies new database changes when they are merged](https://supabase.com/docs/guides/deployment/branching/github-integration) to the main branch. The build adds no GitHub job that applies them, and never applies one by hand or through a Supabase tool. After each merge, the build checks that the change was applied before it releases screens that need it.
5. Changes that remove or rewrite data are split: add the new, move the data, remove the old in a later release.
6. Until the pilot's data goes in, the build may change the database freely. After that, any change that rewrites or removes existing customer data waits for the owner's yes and a confirmed backup from that day. **Both come before the merge**, because the merge itself applies the change.
7. Demo Exports stays in production permanently, marked as demo, and is left out of usage totals.
8. Alpha Testing (SIT) also runs inside Demo Exports, before the pilot's data goes in.
9. On preview links, Demo Exports users do two-factor by email code, because previews don't hold the key that unlocks authenticator secrets.
10. **One file bucket (AD-24).** Each customer's files sit in that customer's own folder, Demo Exports included. The keys above work on this bucket only, never the whole Cloudflare account.
11. **Preview links hold no file key,** so they can't open, add or delete any file. Where a file would show, the screen says "Files aren't available on preview links." This text never appears in production.
12. **File features are checked twice:** in the automatic tests with stand-in files (the picture test too), then on production as Demo Exports after release. A test never touches the real bucket.

### 9.1 Backups

| When | Database backup |
|---|---|
| Until just before the pilot | [Daily, kept 7 days](https://supabase.com/docs/guides/platform/backups) |
| From just before the pilot's data (Q6) | [PITR](https://supabase.com/docs/guides/platform/manage-your-usage/point-in-time-recovery), 7 days |

1. Restoring stops the product while it runs. Plan the time.
2. **Files on R2:** only the clean-up jobs can delete.
3. **Restore drill** (practice restore) before go-live: a backup is restored into a temporary project, checked, then deleted the same day (§19.3). It isn't a second working database.

---

## 10. Retention

1. A nightly job deletes data older than each customer's setting, file first, then its row. If a file fails, the row stays and is retried.
2. Ranges and defaults are in PRD section 9.
3. **Audit trail:** kept at least 5 years, with no automatic delete in version 1 (Q9).
4. **Cancelled customer:** data deleted after 90 days. The audit trail and payment records stay.
5. Work data stays while the customer is active.
6. Shortening a setting shows how much will go tonight and asks for "DELETE".

---

## 11. Performance rules

1. Server and database both in Mumbai (§13.1).
2. Screens read `daily_summaries`, not raw minutes. Raw rows are read only for one person's day.
3. A page makes at most 2 waves of database calls and 20 calls in total (§13.3).
4. Lists show 50 rows a page. Every column used in a security rule or filter has an index.
5. Images load small first, then full size. Only those on screen load.
6. Big reports (over 100,000 rows) and exports run as background jobs and arrive by email.
7. One scheduled job runs each minute and stops at once if nothing is due.
8. Targets: click response within 0.1 second; pages within 0.5 second for 95% of loads.
9. Automatic tests use at least two customers and thousands of rows, and fail if a page gets slower than its limit.

**Expected load for every 1,000 devices [Guessing]:** about 1 million rows a day and one check-in per device per minute. Measure it during the pilot, then set the database size.

---

## 12. Not used

---

## 13. Open questions

None of these stops the build. It uses: A-1 off, A-2 the allow-list step in the setup guide, A-3 yes, A-4 yes, A-5 SMS off.

| # | Question | Why it matters | Blocks build | Who answers | Raised |
|---|---|---|---|---|---|
| A-1 | Spike #3 report: which signals can be limited to one Windows account? | Until then they stay off on employee-owned devices (3.5) | No | The owner | 22 Dec 2026 |
| A-2 | Spike #2 report: what did Defender do? | Setup guide and support steps | No | The owner | 22 Dec 2026 |
| A-3 | **Closed, yes.** Is a temporary project for the restore drill allowed, given "one database"? | Proves backups work | No (go-live) | The owner | 22 Dec 2026 |
| A-5 | Which SMS provider? | SMS stays off until then | No | The owner | 22 Dec 2026 |
| A-4 | **Closed, yes.** Does Demo Exports stay in production after go-live? | Preview links need it; §21 says no demo data | No | The owner | 22 Dec 2026 |
| Q-3 | **Closed, yes.** Is daydesk.in owned? | All addresses and email depend on it | No | The owner | 16 Dec 2026 |

---

## 14. Standard check (v8.1)

| Rule | Status |
|---|---|
| §1.2 Secrets [NN] | Met, section 8 |
| §6.6, §6.7 Server checks and row security [NN] | Met, section 5 |
| §7.3, §2.1 IDs [NN] | Met, section 4 |
| §10.1 Audit add-only [NN] | Met (Q9) |
| §13.1, §13.2 [NN] | Met, sections 5 and 11 |
| §16 Industry neutrality [NN] | Met. No industry-specific items |
| §24.6, §24.10 Console contents [NN] | **Owner-approved exception** (Q7): separate Usage page, totals only |
| [DEFAULT] overrides | §4.1 file storage, §7.2 email required, §14 and §21 demo data, §19.1 environments. Reasons in 05-decisions.md |

---

# PART B: BUILD DETAIL

Part A explains the system. Part B is for Claude Code, so it can build without stopping to ask. The owner only needs section 16.

## 15. How the build decides without asking

### 15.1 Which document wins

1. The SaaS standard's [NN] rules, with the approved exceptions in 05-decisions.md.
2. The owner's newer decisions, where they change the PRD: first `06-build-plan.md` section 1 (DayDesk is a disclosed product, AD-22), then `03-screens.md` and `05-decisions.md`.
3. `01-prd.md`: what the product does. Section 7 gives the normal path, edge case and exact failure text for every story.
4. This document: how it is built.
5. `03-screens.md` (written when the screens are frozen) and the prototype: how it looks.
6. `06-build-plan.md`: the order.

If the prototype and PRD differ on **behaviour**, the PRD wins, unless a newer decision of the owner's (point 2) changed it. If they differ on **looks**, the prototype wins.

### 15.2 When something isn't written down

1. Use the default in section 21.
2. No default there: copy the closest pattern already in the prototype or the product.
3. Still unclear: pick the option that shows less data, can be undone, and costs nothing.
4. Write one line in `docs/decision-log.md` (what, why, what was rejected) and carry on.
5. Never leave a "to do", a placeholder screen or a button that does nothing.

### 15.3 When something fails

1. A test fails: fix the code. Never skip or weaken a test (§18.3).
2. Three different fixes fail: write the problem down, build the PRD's fallback if it has one, and continue with the next story.
3. An outside service or key is missing: build and test against a stand-in, add it to `docs/progress.md`, and continue.
4. Each milestone gets a second, fresh Claude review of the change for security and PRD match, and its findings are fixed before merging.

### 15.4 The four hard stops

The build stops and waits **only** for these. Everything else continues around them.

1. Spending money or opening an account.
2. Changing or deleting real customer data, once the pilot's data is in.
3. An [NN] rule that can't be met.
4. Sending anything to real people outside Demo Exports, and going live.

## 16. What only the owner can do

Do these once, before the build starts. Claude can't do them, because they need your identity or your device.

| # | Task | Needed for |
|---|---|---|
| 1 | Point daydesk.in to Vercel and Zoho CPaaS | Addresses, email |
| 2 | Open the DayDesk projects on Supabase (Mumbai), Vercel, Sentry, Zoho CPaaS (India) and Cloudflare | Everything |
| 3 | Create the empty GitHub repository | Code |
| 4 | Paste the keys from section 8 into the places named there | Everything |
| 5 | Keep a Windows 10 device on, and a Windows 11 device before the pilot, during the Windows program milestones | Building and testing the program |
| 6 | Save the Product ID and set up your own console sign-in | Console |
| 7 | At the end: sign in, click through, say go live | Go-live |

## 17. Columns for the tables that matter most

Types are in plain form. "→" means it points to that table. Every table also has `id` (random UUID), `entity_id`, `created_at`, `updated_at`. Tables not listed here take their columns from the prototype form for that screen.

| Table | Columns |
|---|---|
| `users` | `user_number` (8 digits, locked), `first_name`, `last_name`, `preferred_name`, `employee_id`, `title` (designation), `mobile` (with country code), `reporting_manager_id` → users, `role_id` → roles, `home_location_id` → locations, `area_id` → areas, `mode_override` (background / interactive / empty = role's mode), `is_monitored`, `has_work_login`, `task_check_on`, `private_time_allowed`, `scope_set_id` → scope_sets, `status` (invited / active / suspended / deactivated), `last_active_at` |
| `user_logins` | `user_id`, `auth_user_id`, `username` (unique in the product, lowercase), `email` (unique in the product), `password_set_by`, `force_password_reset`, `two_factor_on`, `two_factor_locked` |
| `roles` | `name`, `base` (super_admin / admin / manager / employee / view_only), `default_mode`, `two_factor` (off / optional / mandatory), `remember_days`, `ai_allowed`, `is_locked` |
| `scope_items` | `scope_set_id`, `side` (include / exclude), `kind` (all / location / area / same_area / team / person), `target_id`, `location_ids` (for same_area) |
| `devices` | `number` (DEV-001…, or the company's own, at most 12), `sequence` (the turn in which it joined, never changes), `wake_channel` (random, never shown to any user), `type` (computer / mobile_phone), `system` (windows / mac / android / ios), `form` (desktop / laptop, only when an Admin chose), `description`, `windows_name`, `device_use` (personal / multi_user / shared), `ownership` (company / employee), `private_accounts` (only of a company's device that isn't shared), `only_selected` (follows from the last two and can't be written), `person_id`, `location_id`, `area_id`, `seat_state` (ok / waiting / unassigned), `program_version`, `last_seen_at`, `clock_offset_seconds`, `settings_version` |
| `device_accounts` | `device_id`, `account_fingerprint`, `label`, `person_id`, `is_work_account`. Unique: one person once per device |
| `device_keys` | `device_id`, `key_hash`, `issued_at`, `cancelled_at`, `cancelled_by`, `last_used_at` |
| `activity_minutes` | `device_id`, `person_id`, `location_id`, `area_id`, `minute_at`, `state` (active / idle / private / locked), `keys`, `clicks`, `mouse_active`. Unique: device + minute + person |
| `app_usage` | `device_id`, `person_id`, `started_at`, `ended_at`, `app_name`, `window_title`, `site_host`, `site_address`, `is_private_window` |
| `daily_summaries` | `day`, `person_id` or `device_id`, `first_at`, `last_at`, `worked_min`, `idle_min`, `break_min`, `private_min`, `productive_min`, `neutral_min`, `unproductive_min`, `extra_min`, `keys`, `typing_min`, `clicks`, `shifts`, `shift_from`, `shift_to`, `is_late`, `marks` (a letter for each 10 minutes of a day that is over), `state` (complete / partial / no_data) |
| `screenshots` | `device_id`, `person_id`, `taken_at`, `screen_no`, `file_path`, `thumb_path`, `bytes`, `reason` (schedule / rule / on_demand), `rule_id`, `is_blurred`, `blur_reason`, `screen_text` (searchable) |
| `recordings` | `device_id`, `person_id`, `started_at`, `seconds`, `screen_no`, `file_path`, `bytes`, `reason`, `rule_id`, `state`, `screen_text` (searchable) |
| `print_jobs` | `device_id`, `person_id`, `sent_id`, `printed_at`, `document`, `printer`, `pages`, `copies`, `is_colour`, `app_name`, `has_images`. Unique: one `sent_id` for each device |
| `print_pages` | `print_job_id`, `page_no`, `file_path`, `bytes`. Unique: one for each page of a job |
| `usb_events` | `device_id`, `person_id`, `sent_id`, `happened_at`, `device`, `is_plugged_in`. In this table and the next five: unique, one `sent_id` for each device |
| `scan_events` | `device_id`, `person_id`, `sent_id`, `happened_at`, `scanner`, `app_name`, `file_name` |
| `clipboard_events` | `device_id`, `person_id`, `sent_id`, `happened_at`, `copied_text` (1,000 characters; empty for a picture) |
| `network_events` | `device_id`, `person_id`, `sent_id`, `kind` (wifi / cable / drop), `name`, `started_at`, `ended_at` |
| `failed_signins` | `device_id`, `person_id`, `sent_id`, `happened_at`, `account_name` (empty when the device doesn't know it) |
| `private_time` | `device_id`, `person_id`, `sent_id`, `started_at`, `ended_at` |
| `location_snapshots` | `device_id`, `person_id`, `happened_at`, `place` (empty: unknown) |
| `rules` | `name`, `type` (web / word / idle / late / hours / usb / signin / priv / offline / pattern / tamper / clip), `trigger` (settings for that type), `scope_set_id`, `valid_mode` (always / until / while), `valid_until`, `conditions`, `window`, `actions`, `is_on`, `last_fired_at` |
| `email_recipients` | `rule_id` or `report_schedule_id` (exactly one), `user_id` or `outside_email` (exactly one, lowercase); the same recipient can't be added twice |
| `alerts` | `type`, `rule_id`, `device_id`, `person_id`, `fired_at`, `count` (repeats within 10 minutes), `detail`, `state` (new / reviewed / dismissed), `reviewed_by` |
| `tasks` | `code` (P004-TSK-019), `project_id`, `board_id`, `parent_id`, `type_id`, `title`, `description`, `status`, `priority`, `assignee_id`, `start_on`, `due_on`, `estimate_min`, `is_billable`, `idle_pause` (inherit / on / off), `archived_at` |
| `timer_entries` | `task_id`, `person_id`, `started_at`, `ended_at`, `state` (running / paused / stopped), `stop_reason` (person / other_task / safety / deactivated), `edited_by`, `edit_reason`. Unique: one running or paused per person |
| `timer_segments` | `timer_entry_id`, `from_at`, `to_at`, `kind` (work / paused / idle / private) |
| `task_checks` | `timer_entry_id`, `task_id`, `person_id`, `app_or_site`, `minutes`, `tier` (allowed_not_expected / not_allowed), `state` (open / accepted_once / added_to_list), `decided_by` |
| `timesheets` | `person_id`, `week_start`, `state` (draft / submitted / approved / returned), `approver_id`, `note` |
| `capture_settings` | `level` (company / location / role / person / device), `target_id`, `device_use`, `shot_minutes`, `blur`, `shots_off` |
| `audit_log` | `actor_id`, `actor_name`, `action`, `target_kind`, `target_id`, `before_after`, `ip`, `device`, `via` (screen / ai / console / system) |

**Limits:** person names 50 characters each; other names 2 to 120; task title 200; description 20,000; copied text 1,000; attachment 25 MB; device number 12; renamed word 1 to 30 letters.

**Project code:** P001 upward per customer, never reused. **Task code:** TSK-001 upward within its project. **Device number:** DEV-001 upward per customer. Each comes from a counter row in the same save, so two people can't get the same number.

## 18. Checked functions (every way data can change)

Each one: checks the permission, checks the customer and scope, validates, saves, writes the audit row, and returns the same answer if sent twice.

| Area | Functions |
|---|---|
| Console | `customer_create`, `customer_update_plan`, `customer_lock`, `customer_unlock`, `payment_record`, `seats_decide`, `banner_publish`, `rollout_start`, `rollout_pause` |
| Company | `company_update`, `terms_save`, `retention_set`, `support_access_open`, `support_access_close`, `export_start`, `super_admin_transfer`, `checklist_tick` |
| People | `user_create`, `user_update`, `user_deactivate`, `user_reactivate`, `user_set_scope`, `user_set_mode`, `user_set_check`, `role_save`, `role_duplicate`, `team_save`, `invite_send`, `two_factor_reset`, `import_preview`, `import_commit` |
| Sign-in | `password_reset_request`, `password_reset_finish`, `password_change`, `two_factor_start`, `two_factor_finish`, `backup_codes_create`, `sessions_end_mine`, `sessions_end_others` (Super Admin only), `auto_sign_out_save` (Super Admin only) |
| Places | `location_save`, `location_deactivate`, `area_save`, `area_deactivate` |
| Devices | `device_assign`, `device_describe`, `device_account_match`, `device_is_same`, `device_key_cancel`, `enrolment_code_renew`, `uninstall_request`, `uninstall_approve` |
| Settings | `rule_save`, `rule_toggle`, `rule_delete`, `alert_rule_save`, `capture_save`, `profile_put`, `profile_end`, `profiles_upload`, `shift_save`, `shift_remove`, `break_save`, `target_save`, `approver_save`, `notification_save` |
| Media | `media_link` (check, then link), `screenshot_blur`, `live_start`, `live_extend`, `live_end`, `capture_now`, `record_start`, `record_stop` |
| Messages | `template_message_save`, `template_message_reset`, `channel_switch`, `push_allow`, `push_remove` |
| Alerts | `alert_review`, `alerts_silence_today`, `alerts_silence_undo`, `dispute_open`, `dispute_decide` |
| Work | `project_save`, `project_archive`, `board_save`, `task_save`, `task_move`, `task_archive`, `comment_add`, `file_add`, `template_save`, `template_apply`, `recurrence_save`, `field_save` |
| Time | `timer_start`, `timer_pause`, `timer_resume`, `timer_stop`, `timer_edit`, `untagged_confirm`, `check_accept_once`, `check_add_to_list`, `timesheet_submit`, `timesheet_decide`, `self_report_save` |
| Billing | `client_save`, `rate_save`, `exchange_rate_save`, `budget_save` |
| Reports | `report_run`, `schedule_save`, `schedule_remove` |
| Windows program only | `device_enrol`, `device_check_in`, `device_upload_batch`, `device_upload_link`, `device_media_done`, `device_live_answer` |

**Error codes** (one shared list turns them into the PRD's wording): `forbidden`, `not_found`, `in_use`, `invalid`, `duplicate`, `limit_reached`, `seat_needed`, `expired`, `locked`, `too_many_tries`, `offline`, `private_time`.

## 19. Messages between the Windows program and the server

| Message | When | Sends | Gets back |
|---|---|---|---|
| Enrol | First run | Enrolment code, device name, Windows version | Device key |
| Check in | Every minute | Settings version held, program version, clock, status | "No change", or new settings; any waiting command |
| Upload batch | Every 5 minutes; at once for an alert | Minutes, app usage, events, batch number | Accepted, or which rows were refused and why |
| Upload link | Before each file | Type, size, time | A link to its own folder, valid 5 minutes |
| File done | After each file | File name, size, screen text | Saved |
| Live answer | After a live request | Connection details | Connected or ended |

1. **Settings sent to a device** are already worked out: the server applies person or device → role → location → company, so the program just follows them.
2. **Commands:** `capture_now`, `record`, `live_start`, `live_stop`, `update`, `remove`, `key_cancelled`.
3. **Retry:** after 10 seconds, then doubling up to 15 minutes.
4. **Refused key:** the program stops recording, keeps nothing new, and tries to check in once an hour.
5. **Waiting for seat, locked for non-payment after the 15 days, or Unassigned:** the settings say "record nothing"; only health and tamper events are sent.

### 19.1 Messages a rule can send

1. **Choices:** email to the reporting manager, email to chosen users or typed addresses, push to the reporting manager, push to chosen users, push to the employee (Interactive mode only), SMS to the reporting manager. Any mix, together with capture actions.
2. Every rule that notifies someone gets its own event in Template Master.
3. A message says what happened and links to DayDesk. It never contains a screenshot, recording or screen text, because an email address outside the company skips the four checks.
4. **Recipients** are stored as a user or as an outside address (`03-screens.md` section 9.2). A user's email is looked up at sending time, so a changed email is followed and a deactivated user stops receiving. The search only ever returns active users of the same customer. Adding or changing an outside address, in a rule or a scheduled report, is written to the audit trail, and so is each scheduled report sent to one.
5. No reporting manager set: the message goes to the Admins, in the app only.
6. **Reporting manager** decides who gets notices and approvals. It does not by itself let anyone see more data; teams and viewing scope still decide that.
7. **SMS** is built but stays off. In India it also needs a registered sender and message templates (DLT).
8. A failed message is retried once, then shown in the delivery log.
9. The full list of message events, with each one's starting channels, is `03-screens.md` section 10.2. Codes and security emails can't be switched off.

## 20. Background jobs

One scheduler tick each minute runs whatever is due and stops if nothing is (§13.3 A23).

| Job | When | Does |
|---|---|---|
| Alerts | Every minute | Device silent 15 minutes, late login, long idle; groups repeats within 10 minutes; sends urgent emails |
| Timers | Every minute | Pause on idle, safety stop |
| Summaries | Every 5 minutes | Updates today's `daily_summaries` for devices that sent data |
| Task check | Every 15 minutes | Compares timer periods with app usage |
| Day close | 02:00 in each location's time zone | Final summary for yesterday; later uploads recalculate that day |
| Patterns | After day close | Anomaly flags, risk score, possible other user |
| Daily digest and manager summary | 08:00 in the recipient's home location | One email per person |
| Scheduled reports | At their set time | Build, email |
| Recurring tasks | 00:05 per location | Creates today's copies |
| Retention | 01:00 IST | Deletes expired files, then rows |
| Subscription | 06:00 IST | Reminders, lock after 7 days, stop recording 15 days later, delete 90 days after cancellation |
| Usage totals | 03:00 IST | Devices, storage, live-view minutes per customer |
| Next month's slices | 25th of each month | Creates them two months ahead |
| Rollout watch | Every 15 minutes during a rollout | Stops it if more than 2% of updated devices crash or go silent |

A failed job is retried 3 times, then reported to Sentry. One failing job never stops the others.

## 21. Defaults

Items marked * come from the PRD, tool map or prototype. The rest were proposed by Claude and confirmed by the owner on 22 Dec 2026. The build uses them as they are.

**Who can change them:** each customer's Super Admin or Admin can change every setting below for their own company, in Settings, without affecting other customers. The exceptions are fixed for all customers in version 1: break detection, image quality, live video quality, task statuses and priorities. DayDesk's own team sets the yearly discount and the support contact. The calculation rules in section 22 are also fixed.

| Setting | Default |
|---|---|
| Screenshot frequency | 5 minutes* (shared device 15 minutes*) |
| Idle after | 5 minutes* |
| Late login grace | 15 minutes* |
| Long idle alert | 30 minutes* |
| Unproductive apps alert | 20 minutes a day* |
| Failed sign-ins alert | 3 in 10 minutes* |
| Device silent alert | 15 minutes, in shift hours* |
| Off-task limits | 10 minutes allowed-not-expected; 2 minutes not allowed* |
| Task timer pauses when idle | On* |
| Task timer safety stop | 10 hours* |
| Private time limit | 60 minutes a day* |
| Estimate alert | 10% over* |
| Budget alert | 100% used* |
| Clipboard, location, live-view sound, discard idle | Off* |
| Message channels | In-app always on; email and browser push on*; SMS off* until a provider is set up |
| Rounding | Off* (choices: 5, 10, 15 minutes) |
| Manager sees | Whole reporting chain* |
| Default mode | Admin, Manager, Employee: Interactive*. Super Admin, View Only: Background* |
| Break allowance | 60 minutes a day; 15 minutes grace |
| Break detection | Away 20 to 120 minutes inside the learned lunch window |
| Recording length | 2 minutes (1 to 10*) |
| Rule screenshots for X minutes | 5 (1 to 30*), one a minute* |
| Working week | Monday to Saturday, 09:30 to 18:30 |
| Week starts | Monday |
| Image quality | WebP, longest side 1,920 pixels, about 150 KB*; small copy 320 pixels |
| Live video | Up to 1,280 pixels wide, 10 pictures a second, quality drops first on slow links |
| Task statuses | To do, In progress, In review, Done |
| Priorities | Low, Normal, High, Urgent |
| Starter templates | 4 neutral boards (General project, Recurring operations, Client work, Hiring), 5 to 8 plain tasks each. Closes PRD Q-13 for the build |
| Yearly discount | 0% until one is set in the console |
| Support contact shown to customers | support@daydesk.in |

## 22. How the numbers are worked out

| Number | Rule |
|---|---|
| Worked | Minutes the person is signed in and not idle, private or locked. With "discard idle" off, idle is shown beside worked, never hidden inside it |
| Idle | No key, click or mouse movement for the idle limit. Counted from the start of the gap |
| Attendance | First and last active minute of the shift day |
| Shift | The permitted shift whose start is nearest the first activity. Overnight work counts on the start date |
| Productive % | Productive minutes ÷ (productive + neutral + unproductive) × 100, whole number |
| App group | The closest profile that names it: person, device, team, area, location, whole company, then the company list, else neutral. If two that are equally close disagree, the more allowing one wins |
| Typing speed | Key presses ÷ 5 ÷ typing minutes. A typing minute has at least 10 key presses. Under 5 typing minutes shows "—" |
| Click rate | Clicks ÷ mouse-active minutes |
| Off-task | Minutes in one app within one timer period, over its tier's limit |
| Untagged time | Worked minutes with no timer. Suggest the task whose expected apps match most, if over half match |
| Person on two devices at once | The minute counts once, on the device with more input |
| Possible other user | Typing speed or click rate over 1.75 times, or under 0.5 times, the 30-day usual for 30 minutes; or over 2 hours outside usual hours. Needs 30 days |
| Suspicious input | Same gap between inputs (within 0.2 second) for 30 minutes, with no key presses |
| Productivity drop | 15 points under the person's 4-week average for 3 working days |
| Risk score (0 to 100) | Suspicious input 35, possible other user 30, productivity drop 15, off-hours work 10, first-time unproductive app 10; last 7 days, each counted once. Over 60 "Review", 41 to 60 "Watch" |
| Budget used | Tracked hours × the most specific rate: person, role, project, client |

Flags and scores are for a person to review. Nothing changes someone's hours or pay by itself.

## 23. Matching the prototype

1. **Copy, don't redraw.** `tokens.css` and `console.css` move into the product unchanged and stay the only source of colours, spacing, sizes and fonts. No other colour is written in code.
2. Fonts are the same (Source Sans 3, Source Code Pro) but hosted by us, not loaded from Google.
3. Every prototype screen becomes one page with the same title, columns, order, buttons, labels and empty-state text.
4. The sample people and numbers in the prototype become Demo Exports' data, so the two can be compared side by side.
5. Every screen has four states: normal, loading (grey blocks in the final shape), empty, and error with the PRD's exact text.
6. **Picture test:** each screen is photographed at 1,280 pixels, light and dark, beside the prototype's own screen with the same data. More than 2% difference fails, unless the change is listed in `03-screens.md`. Every Monitor and Work screen must also work at 360 pixels wide, including live view, screenshots and recordings, stacked as one list. This replaces PRD J9.
7. **Not copied:** the "Prototype tools", "View as", coverage map and pop-up simulator; the accent colour picker; "Depends on Stage 3" tags; and the prototype's old console pages. The console follows section 7, stays plain, and is outside the picture test.
8. The prototype now includes Refresh, clock, location selector and the update notice in the top bar, so they are copied like everything else.
9. The build uses prototype version 1797927072-f0de (22 Dec 2026), source in `daydesk/prototype/src/`. If the owner changes the screens before approving them, `03-screens.md` names the newer one and that wins.
10. The full list of allowed differences is `03-screens.md` section 17. Nothing else may differ.

## 24. Every version 1 story: where it lives

All 98 version 1 stories. "Screen" is the page name in the prototype source. The exact steps, edge cases and messages for each are in PRD section 7, and **each line there becomes an automatic test**. A story is finished only when its normal path, edge cases and failure text all pass and its screen passes the picture test.

| Story | What | Screen | Tables | Changed by |
|---|---|---|---|---|
| A1 | Product Admin creates a customer | `pa-customers` | entities, subscriptions, users | customer_create |
| A2 | First-login checklist | `set-checklist` | entities | checklist_tick |
| A3 | Masters and viewing scope picker | `set-users` | locations, areas, teams, users, roles, scope_sets | location_save, user_create, user_set_scope, role_save |
| A4 | Import from spreadsheet | `set-import` | import_jobs | import_preview, import_commit |
| A5 | Terminology Master | `set-terms` | terminology | terms_save |
| A6 | Request seats; Waiting for seat | `set-subscription` | seat_requests, devices | seats_decide |
| A7 | Product Admin customer list | `pa-customers` | subscriptions, payments, usage_events | payment_record, customer_lock |
| A8 | Announcement banners | `pa-banners` | announcements | banner_publish |
| A9 | Deactivate a person | `set-users` | users, device_assignments, sessions | user_deactivate |
| A10 | Export all company data | `set-export` | export_jobs | export_start |
| A11 | 24-hour support access | `set-support` | support_access | support_access_open, media_link |
| B1 | Company installer; Unassigned devices | `mon-all-devices` | enrolment_codes, device_keys, devices | device_enrol |
| B2 | Use, ownership and monitored accounts | `device-DEV-011` | Devices, device_assignments, device_accounts | device_assign |
| B3 | Multi-user device accounts | `device-DEV-019` | device_accounts | device_account_match |
| B4 | Mode by role, changed per person | `set-roles` | roles, users | role_save, user_set_mode |
| B5 | Quiet mode: no pop-ups, but listed and disclosed (DC-1 to DC-3) | `demo-device` | users, roles | device_check_in |
| B6 | Protected service, tamper log | `mon-alerts` | alerts | device_upload_batch |
| B7 | Uninstall with approver and email code | `mon-uninstall` | uninstall_requests, sign_in_codes | uninstall_request, uninstall_approve |
| B8 | Staged program updates | `pa-rollout` | program_versions, program_rollouts | rollout_start, rollout_pause, device_update_link |
| B9 | 7 days offline store | `device-DEV-012` | activity_minutes, screenshots | device_upload_batch |
| B10 | Device health and clock check | `device-DEV-010` | Devices | device_check_in |
| B11 | Hardware inventory | `device-DEV-007` | device_hardware | device_upload_batch |
| C1 | Worked, idle, attendance | `mon-people` | activity_minutes, daily_summaries | Summaries job |
| C2 | Apps and websites | `person-40128634` | app_usage | device_upload_batch |
| C3 | Typing speed, click rate, mouse | `mon-input` | activity_minutes, daily_summaries | Summaries job |
| C4 | Screenshots at 4 levels | `mon-capture` | capture_settings, screenshots | capture_save, device_media_done |
| C5 | Blur or screenshots off | `mon-capture` | capture_settings | capture_save |
| C6 | Recordings | `mon-recordings` | recordings | record_start, device_media_done |
| C7 | Screen text (OCR) | `mon-ocr` | screenshots, recordings | device_media_done, screen_text_search, screen_text_of |
| C8 | Print jobs with page images | `mon-print` | print_jobs, print_pages | device_upload_batch, device_page_link, prints_page, print_pages_of |
| C9 | Scans, USB, clipboard | `mon-peripherals` | scan_events, usb_events, clipboard_events | device_upload_batch, peripherals_log, log_switch_save |
| C10 | Network history | `mon-network` | network_events | device_upload_batch, network_log, device_logs |
| C11 | Location snapshots | `mon-location` | location_snapshots | device_upload_batch, location_log, log_switch_save |
| C12 | Failed Windows sign-ins | `mon-signins` | failed_signins, alerts | device_upload_batch, sign_in_log |
| C13 | Private time | `demo-device` | private_time, alerts | device_upload_batch |
| C14 | Live view sound | `mon-live` | live_view_sessions | live_start |
| D1 | Yesterday's team summary | `mon-home` | daily_summaries, alerts | Read only |
| D2 | Person timeline | `person-40128597` | activity_minutes, app_usage | Read only |
| D3 | Screenshot timeline and day replay | `mon-shots` | screenshots | media_link |
| D4 | Locations → Areas → devices | `loc-ho` | locations, areas, devices | Read only |
| D5 | Live view wall | `mon-live` | live_view_sessions | live_start, live_extend, live_end |
| D6 | Screenshot or record from live view | `mon-live` | screenshots, recordings | capture_now, record_start |
| D8 | Employee My Day | `me-day` | daily_summaries | Read only |
| D10 | Working now board | `mon-now` | Devices, daily_summaries | Read only |
| D11 | Productivity profiles | `mon-profiles`, `profile`, `profile-sheet` | productivity_groups, productivity_items, productivity_profiles, scope_sets, scope_items, daily_summaries | profiles_page, profile_read, profile_used, profile_preview, profile_decides, profiles_set_up, profile_end, profiles_upload |
| D12 | Targets | `mon-targets` | targets | target_save |
| D21 | Managers monitored too | `mon-people` | teams, users | Read only |
| D22 | Not monitored people hidden | `set-users` | users | user_update |
| D13 | Shifts | `mon-shifts` | shifts | shift_save, shift_remove |
| D14 | Breaks | `mon-shifts` | break_policies, lunch_windows, alerts | break_save |
| D15 | Discard idle, rounding | `set-company` | entities, time_rules, daily_summaries | defaults_save |
| D17 | Fake activity detection | `mon-insights` | anomaly_flags | Patterns job |
| D18 | Possible other user | `mon-insights` | anomaly_flags, alerts | Patterns job |
| D19 | Anomaly flags, risk score | `mon-insights` | anomaly_flags, risk_scores | Patterns job |
| E1 | Rules builder | `mon-rules` | rules, scope_sets | rule_save, rule_toggle |
| E9 | Silence alerts for today | `mon-alerts` | alert_silences | alerts_silence_today, alerts_silence_undo |
| E2 | Alert rules | `mon-alertrules` | alert_rules, alerts | alert_rule_save |
| E3 | Blocking with alert fallback | `mon-rules` | rules, alerts | rule_save |
| E8 | Approvers per role | `set-roles` | approver_settings | approver_save |
| E5 | In-app and email, digest | `set-notifications`, `set-templates`, `tpl-<event>` | notifications, notification_settings, message_templates, message_log | notification_save, template_message_save, template_message_reset, channel_switch |
| E6 | Pop-ups, idle prompt, disputes | `demo-device` | alerts, alert_disputes | dispute_open, dispute_decide |
| F1 | Projects, boards, tasks, subtasks | `work-projects` | projects, boards, tasks | project_save, task_save |
| F2 | Task details, comments, history | `task-P001-TSK-004` | tasks, task_comments, task_files, task_history | task_save, comment_add, file_add |
| F3 | My Work | `work-my` | tasks, task_watchers | Read only |
| F4 | Task IDs with project code | `work-tasks` | tasks, projects | task_save |
| F14 | Work dashboard | `work-home` | projects, tasks | Read only |
| F15 | Task header Start / Complete | `task-P001-TSK-003` | tasks, timer_entries, notifications | timer_start, task_move |
| F5 | List, board, table, Gantt | `work-tasks` | saved_views, tasks | task_move |
| F6 | Templates | `work-templates`, a tab in `set-templates` | templates | template_save, template_apply |
| F7 | Recurring tasks, checklists | `work-recurring` | recurrences, checklists | recurrence_save |
| F8 | Custom fields, types, dependencies | `work-fields` | custom_fields, task_types, task_dependencies | field_save |
| F11 | Timesheets | `work-timesheets` | timesheets, timesheet_lines | timesheet_submit, timesheet_decide |
| F12 | Daily self-report | `work-eod` | self_reports | self_report_save |
| F13 | Archive, feedback, org chart | `work-org` | tasks, projects, teams | task_archive, project_archive |
| G1 | Task timer and running-task bar | `work-my` | timer_entries, timer_segments | timer_start, timer_pause, timer_stop |
| G2 | Expected apps per task | `task-P001-TSK-004` | expected_apps | task_save |
| G3 | Two-tier off-task check | `work-check` | task_checks, app_usage | Task check job |
| G4 | Accept once or add to list | `work-check` | task_checks, expected_apps | check_accept_once, check_add_to_list |
| G5 | Estimated vs actual | `work-estimates` | tasks, timer_entries, alerts | Read only |
| G6 | Untagged time suggestions | `work-untagged` | daily_summaries, timer_entries | untagged_confirm |
| G8 | Pause timer when idle | `set-company` | entities, projects, tasks | company_update, task_save |
| G9 | Safety stop after 10 hours | `task-P004-TSK-019` | timer_entries | Timers job, timer_edit |
| G7 | Check off for a person | `set-users` | users | user_set_check |
| H1 | Clients, billable switch | `work-clients` | clients | client_save |
| H2 | Rates and currencies | `work-rates` | rates, exchange_rates | rate_save, exchange_rate_save |
| H3 | Budgets and burn-down | `work-budgets` | budgets, alerts | budget_save |
| I1 | Standard reports, Excel/PDF | `rep-list` | daily_summaries, timer_entries | report_run |
| I2 | Scheduled report emails | `rep-schedules` | report_schedules, email_recipients | schedule_save |
| I3 | Weekly scorecard | `rep-scorecard` | daily_summaries, tasks | Read only |
| J1 | One sign-in, two sites | `sign-in` | user_logins, sessions | Sign-in |
| J2 | Two-factor per role | `set-security` | roles, two_factor_methods | role_save, two_factor_reset |
| J3 | Wrong password email | `sign-in` | sign_in_codes, sessions | Sign-in |
| J5 | Retention per data type | `set-retention` | retention_settings | retention_set, Retention job |
| J6 | Audit trail | `set-audit` | audit_log | Read only |
| J7 | Non-payment lock | `demo-lock` | subscriptions, entities | Subscription job, customer_unlock |
| J8 | AI connector (MCP) | `set-mcp` | ai_connections, ai_activity, roles | role_save |
| J9 | Phone browsers | `demo-phone` | none | Phone layout |
| J10 | Blur one screenshot | `mon-shots` | screenshots, audit_log | screenshot_blur |

## 25. What must exist before the build starts

The PRD, this document, the frozen screens with `03-screens.md`, and `06-build-plan.md`. All are ready. What the build is still waiting for is in `docs/progress.md`.
