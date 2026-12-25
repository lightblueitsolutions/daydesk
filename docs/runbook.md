# Runbook

What to do when something goes wrong. Each step can be followed without reading code.

## Undo a website release

1. Open the `daydesk` project on Vercel, then **Deployments**, and show **Production** only.
2. Find the last version that worked, open its **⋯** menu, choose **Instant Rollback**, then confirm. The old version is live within a minute.
3. Tell Claude which version was undone, so that the fault is fixed in a new pull request.
4. **After a rollback, new versions don't go live by themselves.** When the fix is merged, open the newest Production version's **⋯** menu and choose **Promote to Production**.

Practise this once after a large release: undo the newest version, run **Live check** on GitHub, promote the newest one again, and run **Live check** once more. No data is touched.

## Undo a database change

A database change isn't undone by a website rollback.

1. Claude writes a new file in `supabase/migrations` that puts things back, tests it, and merges it like any other change. Nobody edits the database by hand.
2. This always works, because a change that removes data is made in a later release than the one that stops using it (04-architecture.md section 9, rule 5).
3. If data was lost, restore a backup: Supabase, project `daydesk`, **Database**, **Backups**. The product stops while it runs. The owner decides this.

## Practise a restore

A backup counts only once it has been put back. This makes a second, temporary project next to the live one, which goes on working. Supabase charges for its hours and shows the price first.

1. Supabase, project `daydesk`, **Database**, **Backups**, **Restore to new project**. Choose the newest daily backup, call the project `daydesk-restore-test`, and confirm the price.
2. Claude runs `scripts/restore-drill.sql` in both projects, with the moment of the backup in its first line, and compares the rows of each table. The numbers of tables with `at_that_moment` have to be the same, apart from rows that were deleted since. The other tables have no time of their own, so they may differ by what happened since. The restored project starts no jobs and sends nothing: the website starts them, and it doesn't know this project.
3. Pictures, recordings and files are in Cloudflare and aren't part of a backup. Their rows are.
4. Delete the temporary project the same day: its **Settings**, **General**, **Delete project**. Look at the name twice.
5. Write the day and the result in progress.md.

## Check that a database change was applied

After a merge, Supabase, project `daydesk`, **Database**, **Migrations** lists each file in `supabase/migrations` once. If one is missing, open the newest commit on `main` on GitHub and read its Supabase check.

## Replace a key

1. Make the new key at the vendor. The names are in 04-architecture.md section 8.
2. Vercel, project `daydesk`, **Settings**, **Environment Variables**: edit the key with that name, paste the new value and save.
3. **Deployments**, show **Production** only, newest one, **⋯**, **Redeploy**. If the table in section 8 says the key is used on previews too, redeploy the previews still in use.
4. Open the live site and try what the key is for. Then delete the old key at the vendor, not before.

These keys need more than this, so ask Claude first:

| Key | Why |
|---|---|
| `TOTP_ENCRYPTION_KEY` | Everyone would lose their authenticator app sign-in |
| `SEND_EMAIL_HOOK_SECRET` | Supabase holds it too. Changing one side only stops sign-in emails |
| `VAPID_PRIVATE_KEY` and `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | They are a pair, and everyone must allow browser messages again |

## The check for robots at the sign-in

Cloudflare Turnstile checks the sign-in page and the console's sign-in. It is on while Vercel has both of its keys (04-architecture.md section 8).

1. **Cloudflare is down:** nothing to do. DayDesk then lets people sign in without the check, Sentry says so, and the limit on wrong passwords still stands.
2. **One company's firewall stops Cloudflare:** its people use **Sign in another way**, which sends a code by email, or its IT opens `challenges.cloudflare.com`.
3. **Nobody can sign in, and the page says "We couldn't check that you aren't a robot":** switch the check off. Vercel, project `daydesk`, **Settings**, **Environment Variables**: delete `CLOUDFLARE_TURNSTILE_SECRET_KEY`, then **Deployments**, newest Production one, **⋯**, **Redeploy**. Sentry shows `Cloudflare refuses the sign-in page's check` when the site key is wrong or `daydesk.in` is missing from the widget's hostnames.
4. **Leave Supabase's own CAPTCHA switch off** (Authentication, Attack Protection). It doesn't check sign-ins that come through DayDesk's server, and it stops sign-in on preview links.

## Email

1. The three settings are in section 8 of 04-architecture.md. DayDesk takes the token with or without `Zoho-enczapikey` in front, the address (https) in full or only the server's name, and the sender as `Name <address>` or the address alone. A setting that can't be right counts as missing, and then "Email isn't set up yet" stands in Sentry.
2. When an email doesn't leave, Sentry shows the number that Zoho answered and Zoho's own code, such as `SMI_115` for the daily limit. Zoho lists its codes on its [error page](https://www.zoho.com/zeptomail/help/api/error-codes.html).
3. DayDesk counts on 1,000 emails a day. It holds alerts and reports back once 800 have left, and keeps the rest for codes. Since Zoho reviewed the account (25 December 2026) its own pages name no daily limit, unless one is set for the agent in Zoho under **Settings**, **Sending limits**. A limit there must never be lower than DayDesk's. When customers need more, Claude raises the number with a database change.
4. Zoho sends only while there is credit. The free credit is for 10,000 emails and ends after a month. Before that, buy credit and switch on the automatic top-up.

## Set up a Product Admin

For the first one, a new one, or one who lost both the phone and the backup codes.

1. Claude merges a change that calls `app.invite_product_admin` with the fingerprint of a new private link, and gives the link to the owner privately. Resetting someone ends all they had: sessions, authenticator and backup codes.
2. Find the Product ID: Supabase, project `daydesk`, **Table Editor**, `product_identity`. Keep it in a password manager. Never put it in a message, an email or a screenshot.
3. Open the link within 7 days. Type the Product ID, a name, an email address and a new password.
4. Scan the picture with an authenticator app and type its code.
5. Save the 10 backup codes in the password manager. They show once.

## Unlock the console

After five failed tries, sign-in stops for 30 minutes and every Product Admin gets an email. Someone already signed in can go on. Wait 30 minutes, and try again. If nobody of yours was trying, tell Claude the time of the email.

## Lock or unlock a customer

1. Console, **Customers**, the customer's name, **Lock** or **Unlock**. Recording a payment also unlocks, once no invoice is overdue.
2. Everyone in a locked company sees only the locked page. Nothing is deleted.

## Give a customer the price for shared devices

A plan that runs keeps its seats and prices until you change it, so this is done for each customer.

1. Console, **Prices**: fill in "List price for one shared device a month". While it is empty, a shared device costs as much as a monitored one.
2. Console, **Customers**, the customer's name, **Change the plan**. Beside each kind of seat stands how many devices are set up now. Type at least that many of each: a device without a seat stops recording. A shared device can use a free monitored seat, never the other way round.
3. With a custom price, type the price for one shared device there too. For a free customer both prices are 0.
4. Save, and make the next invoice from the new seats. Invoices already made don't change.

When a customer changes how a device is used, the bill stays as it is. From shared to one person or several people it needs a free monitored seat, or it waits.

## Answer a seat request

1. Console, **Seat requests**. Each one says how many monitored, shared and Work seats are wanted. Press **Approve** or **Decline** and type a code from the authenticator app if it asks.
2. Approved seats count at once, and devices that waited start recording within a minute. Make the invoice outside DayDesk, then add it under the customer.

## Show a banner

1. Console, **Banners**. Write one or two sentences, choose all customers or type their Organisation IDs, and give the first and last day.
2. Employees see it too, so the console refuses words about monitoring. **End now** takes a banner away early.

## Send out a new version of the Windows program

1. Console, **Program updates**. Type the version and the SHA-256 of its installer, and start it. Both are in the file `program.json` of the newest release on GitHub. Take the newest one: the file store keeps it, the one before, and the one that devices are getting. 5% of the devices get it first.
2. After a day without problems it goes to all devices by itself. If more than 2% of the updated devices stop or go silent, it stops by itself and every Product Admin gets an email.
3. **Pause** holds it at any time. **Resume on 5%** starts the day without problems again. After a real fault, send out a new version instead.

## Help a customer with a screenshot or recording

1. Ask their Super Admin to open **Settings**, **Support Access**, and switch it on. It ends by itself after 24 hours.
2. Each look is in the customer's audit trail. Live view is never available.

## Check that error reports work

1. On GitHub, open **Actions**, **Live check**, **Run workflow**, tick **Send one test error to Sentry**, and run it.
2. Within a minute, Sentry's `daydesk` project shows "Live check for [email] on [phone]". The words in brackets prove that personal details are removed.

## When the live site reports an error

Claude looks in Sentry at 00:00, 08:00 and 16:00 India time (**Actions**, **Errors of the live site**; **Run workflow** does it at once). Each new error gets an issue with the label `sentry-autofix`, and Claude writes a change with a test for it.

1. A small change to an ordinary page goes live by itself once every check has passed. The issue closes.
2. Anything else waits: signing in, permissions, money, deletion, messages, devices, the database, or a change of many files. GitHub sends the owner a message. Ask Claude in the project to look at the change with you.
3. The issue is public, so it holds only the error's number, its kind and the file. What the error said stays in Sentry.
4. To stop all this, open **Actions**, **Errors of the live site**, **⋯**, **Disable workflow**.

It needs two secrets on GitHub (**Settings**, **Secrets and variables**, **Actions**): `SENTRY_READ_TOKEN`, and `CLAUDE_CODE_OAUTH_TOKEN` or `ANTHROPIC_API_KEY`. It also needs **Settings**, **Actions**, **General**, **Allow GitHub Actions to create and approve pull requests**. Without the secrets it does nothing.

## An outside package has a known weakness

The check **Outside packages** looks with every change and each morning. When it is red, tell Claude: "Outside packages is red". Claude updates the package, or replaces it when there is no better version. Nothing else is merged before that.

## An AI assistant can't connect, or must be stopped

1. **Settings**, **Role Master**, the person's role: **AI connector (MCP)** must be on. Then the person's own page **AI Assistant**: the switch must be on. The address is `https://www.daydesk.in/connect-ai`.
2. To stop one: **Settings**, **AI Connector (MCP)**, **Disconnect** beside it. To stop all of a role: switch it off in Role Master. Both work at once.
3. What it read or changed stands under **AI activity** on the same page.
