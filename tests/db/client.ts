import pg from "pg";

// The temporary database only. Tests wipe data, so they refuse any other address.
export const databaseUrl = process.env.TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

if (!["127.0.0.1", "localhost"].includes(new URL(databaseUrl).hostname)) {
  throw new Error("Database tests run on the temporary local database only.");
}

export function createPool() {
  return new pg.Pool({ connectionString: databaseUrl, max: 4 });
}
