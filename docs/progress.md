# Progress

The order and the tests for each milestone are in 06-build-plan.md.

| Milestone | State | Notes |
|---|---|---|
| Import of documents and prototype | Done | |
| M0.1 Project set-up and first release | Done | A planted failing test and a made-up key turned the checks red. |
| M0.2 Look and frame | Done | The rail, menu, top bar, banner, table, pop-up, notifications panel and the four states are within 2% of the prototype at 1,280 px, light and dark; the table also on a phone. |
| M0.3 Customers kept apart | Done | Every table is tested with customer A against customer B. Demo Exports is in place with the prototype's made-up people. |
| M0.4 Sign-in | Done | Sign in, forgot password, emailed codes, invitations, first-time password, session ended, and the Account part of My profile. The screens are within 2% of the prototype at 1,280 px, light and dark. |
| M0.5 Two-factor and safety | Built, waiting for release | Authenticator app, emailed codes and backup codes, remembered computers, two-factor for each role, automatic sign-out, signed-in devices and handing Super Admin over. Authenticator secrets are encrypted. My profile, Security and Sign-in and the hand-over page are within 2% of the prototype at 1,280 px, light and dark. |
| M1 The program joins and stays alive | Built, waiting for the tests on a real PC | The Windows program, its tables, its checked functions and its addresses on the site are built. An install trial on Windows 10 passed, against a stand-in server. All PCs (S13) and One PC's health (S14) are within 2% of the prototype at 1,280 px, light and dark. What only a real PC can prove is listed below. |
| M8 Console sign-in and customers | Built, waiting for release | The console opens at its own address only: sign-in in three steps, set-up of a Product Admin, customers, plans, renewals, invoices and payments, prices, usage, activity and backup codes. Changes ask for the second step again. A customer can be locked, and its people then see the locked page (S78), which is within 2% of the prototype at 1,280 px, light and dark. All of it is tested with a made-up Product Admin. |

## Stand-ins

Outside services or keys that are missing. Each is built and tested against a stand-in until the real one exists (04-architecture.md section 15.3).

| Missing | Stand-in | Needed for |
|---|---|---|
| `ZOHO_CPAAS_EMAIL_KEY`, `EMAIL_API_URL`, `EMAIL_FROM` | The tests send to a stand-in. On the live site no code arrives until these exist | M0.4: invitations and codes. M0.5: emailed second steps and hand-over codes. Until then a second step needs an authenticator app |
| The same email keys, for the console | The tests send the console's code to a stand-in. On the live site its last sign-in step can't be passed until the keys exist, and nothing takes its place | M8: signing in to the console |
| A real Product Admin | A made-up one, in the tests only. The owner sets up their own from a private link | M8: using the console |
| `SEND_EMAIL_HOOK_SECRET` | Not needed: DayDesk sends every code itself | None |
| `SMS_PROVIDER_API_KEY` | SMS stays off | Later |
| Keys that Vercel holds for production only | Screens that need them say so on previews | All previews |
| A real PC joined to the live site | The install trial against a stand-in server on GitHub's Windows machine. The site's own tests send the same example messages to the real addresses | M1 |
| A certificate to sign the Windows program | The program is unsigned. It is for internal trials only | M1; signing is needed before the pilot |

## Still to be tested on a real PC

- M1: the company code comes from `enrolment_code_renew`, which a signed-in Admin runs. No code exists before that, so this waits for sign-in (M0.4).
- M1: install with a company code against the live site. The PC shows as Unassigned within 2 minutes.
- M1: a stop on that PC appears on One PC, with one alert.
- M1: the clock set 12 minutes off shows as flagged on One PC.
- M1: the program starts again by itself after Windows restarts, and that isn't reported as a stop.
- M1: Microsoft Defender switched on during an install. It is off on GitHub's machine, so the trial there says nothing about it.
- M1: a full working day of check-ins, with sleep and lost internet in between.

## Needed before the pilot

- In Supabase, under Authentication: switch off new sign-ups, and ask for passwords of at least 8 characters with letters and digits. A sign-up made around DayDesk opens nothing, and its own forms already ask for such a password; this is a second lock. Also switch on "IP address forwarding" under Rate Limits, so that people at different companies don't share one limit.
- Windows 11 test, needed before the pilot. Windows builds and tests run on one Windows 10 PC until then.
- The Windows program signed with a certificate.
- The owner's own console sign-in, tried from start to finish on the live site once emails are sent.
- The mailbox that customers write to, support@daydesk.in, checked by sending a message to it. The locked page points there.
