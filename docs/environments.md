# Environments

One database, by the owner's decision (04-architecture.md section 9). Keys are named here, never shown.

| Environment | Website | Database | Used for |
|---|---|---|---|
| A developer's computer | `npm run dev` | Temporary, from `npx supabase start` | Building |
| Automatic tests | Built and opened inside GitHub's checks | Temporary, made and deleted by each check | Every test, including ones that wipe data |
| Preview link | One address for each pull request on Vercel, open to the team only | The production database, as Demo Exports Private Limited only | Looking at a change |
| Production | `www.daydesk.in`, `monitor.daydesk.in`, `work.daydesk.in`, `product.admin.console.daydesk.in` | Supabase project `daydesk`, Mumbai | Customers |

1. The names of all keys, and where each one lives, are in 04-architecture.md section 8.
2. A preview holds no master key and no file key. Screens that need one use a stand-in there.
3. Error reports go to the Sentry project `daydesk`, marked `production` or `preview`.
4. The console opens only on its own address, and never on a preview. On a developer's computer that address is `http://product.admin.console.localhost:3000`.
