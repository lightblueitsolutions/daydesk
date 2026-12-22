# Progress

The order and the tests for each milestone are in 06-build-plan.md.

| Milestone | State | Notes |
|---|---|---|
| Import of documents and prototype | Done | |
| M0.1 Project set-up and first release | Built, waiting for release | A planted failing test and a made-up key turned the checks red. |
| M1 The program joins and stays alive | In progress | Windows program and its tests exist. Real install test, tables, screens and server routes still to do. |

## Stand-ins

Outside services or keys that are missing. Each is built and tested against a stand-in until the real one exists (04-architecture.md section 15.3).

| Missing | Stand-in | Needed for |
|---|---|---|
| `ZOHO_CPAAS_EMAIL_KEY`, `EMAIL_API_URL`, `EMAIL_FROM` | Emails are kept in the test, not sent | M0.4: invitations and codes |
| `SEND_EMAIL_HOOK_SECRET` | A made-up secret in the tests | M0.4 |
| `SMS_PROVIDER_API_KEY` | SMS stays off | Later |
| Keys that Vercel holds for production only | Screens that need them say so on previews | All previews |
| The PC entrance and its tables, until M0.3 is merged | A stand-in server that runs on the test PC only | M1 |

## Needed before the pilot

- Windows 11 test, needed before the pilot. Windows builds and tests run on one Windows 10 PC until then.
