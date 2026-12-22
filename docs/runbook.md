# Runbook

What to do when something goes wrong. Each step can be followed without reading code.

## Undo a website release

1. Open the `daydesk` project on Vercel, then **Deployments**, and show **Production** only.
2. Find the last version that worked, open its **⋯** menu, choose **Instant Rollback**, then confirm. The old version is live within a minute.
3. Tell Claude which version was undone, so that the fault is fixed in a new pull request.
4. **After a rollback, new versions don't go live by themselves.** When the fix is merged, open the newest Production version's **⋯** menu and choose **Promote to Production**.

## Undo a database change

A database change isn't undone by a website rollback.

1. Claude writes a new file in `supabase/migrations` that puts things back, tests it, and merges it like any other change. Nobody edits the database by hand.
2. This always works, because a change that removes data is made in a later release than the one that stops using it (04-architecture.md section 9, rule 5).
3. If data was lost, restore a backup: Supabase, project `daydesk`, **Database**, **Backups**. The product stops while it runs. The owner decides this.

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

## Check that error reports work

1. On GitHub, open **Actions**, **Live check**, **Run workflow**, tick **Send one test error to Sentry**, and run it.
2. Within a minute, Sentry's `daydesk` project shows "Live check for [email] on [phone]". The words in brackets prove that personal details are removed.

## Who holds what

The owner holds the accounts for GitHub, Vercel, Supabase, Sentry, Cloudflare and Zoho.
