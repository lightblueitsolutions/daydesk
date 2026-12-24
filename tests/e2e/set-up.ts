import { sql } from "./people";

/** Hundreds of tests share one day and one database here, and would use up the day's emails. tests/db/messages.test.ts tests that limit. */
export default async function setUp() {
  await sql("update public.platform_settings set daily_emails = 10000");
}
