# Progress

The order and the tests for each milestone are in 06-build-plan.md.

| Milestone | State | Notes |
|---|---|---|
| Import of documents and prototype | Done | |
| M0.1 Project set-up and first release | Done | A planted failing test and a made-up key turned the checks red. |
| M0.2 Look and frame | Done | The rail, menu, top bar, banner, table, pop-up, notifications panel and the four states are within 2% of the prototype at 1,280 px, light and dark; the table also on a phone. |
| M0.3 Customers kept apart | Built, waiting for release | Every table is tested with customer A against customer B. Demo Exports is in place with the prototype's made-up people. |
| M1 The program joins and stays alive | In progress | The Windows program, its tables, its checked functions and its addresses on the site are built. An install trial on Windows 10 passed, against a stand-in server. S13 and S14 come next, then the tests on a real PC below. |

## Stand-ins

Outside services or keys that are missing. Each is built and tested against a stand-in until the real one exists (04-architecture.md section 15.3).

| Missing | Stand-in | Needed for |
|---|---|---|
| `ZOHO_CPAAS_EMAIL_KEY`, `EMAIL_API_URL`, `EMAIL_FROM` | Emails are kept in the test, not sent | M0.4: invitations and codes |
| `SEND_EMAIL_HOOK_SECRET` | A made-up secret in the tests | M0.4 |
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

- Windows 11 test, needed before the pilot. Windows builds and tests run on one Windows 10 PC until then.
- The Windows program signed with a certificate.
