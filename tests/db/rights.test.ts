import { afterAll, expect, it } from "vitest";
import { timeZones } from "../../src/lib/time-zones";
import { rightRows, sensitiveRows } from "../../src/modules/roles/rights";
import { createPool, trial } from "./client";

const pool = createPool();
afterAll(() => pool.end());

it("Role Master shows every right there is, once", async () => {
  await trial(pool, async (query) => {
    const rights = await query<{ key: string; sensitive: boolean }>(
      "select key, not may_have <@ starts_with as sensitive from app.permissions order by key",
    );
    const plain = rightRows.flatMap((row) => row.steps.flatMap((step) => step.rights));
    const starred = sensitiveRows.map((row) => row.right);
    expect([...plain, ...starred].sort()).toEqual(rights.map((right) => right.key));
    expect([...starred].sort()).toEqual(rights.filter((right) => right.sensitive).map((right) => right.key));
  });
});

it("the database knows every time zone on the list", async () => {
  expect(timeZones.length).toBeGreaterThan(300);
  expect(timeZones[0]).toBe("Asia/Kolkata");
  await trial(pool, async (query) => {
    const unknown = await query(
      "select zone from unnest($1::text[]) zone where zone not in (select name from pg_catalog.pg_timezone_names)",
      [timeZones],
    );
    expect(unknown).toEqual([]);
  });
});
