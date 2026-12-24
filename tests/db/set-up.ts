import pg from "pg";
import { databaseUrl } from "./client";

/**
 * Supabase loads a guard for whatever the website asks: it refuses a change or a delete that has no WHERE. The tests ask
 * as the owner of the database, who doesn't have it, so they get it here, switched off. `actAs` in client.ts switches it
 * on while a test asks as the website does.
 */
export default async function setUp() {
  const address = new URL(databaseUrl);
  address.username = "supabase_admin";
  const client = new pg.Client({ connectionString: address.href });
  await client.connect();
  try {
    await client.query("load 'safeupdate'");
    await client.query("grant set on parameter safeupdate.enabled to postgres");
    await client.query("alter role postgres set safeupdate.enabled = off");
    await client.query("alter role postgres set session_preload_libraries = supautils, safeupdate");
  } finally {
    await client.end();
  }
}
