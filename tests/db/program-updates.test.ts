import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { asServer, createPool, refusal, trial, type Query, type Row } from "./client";
import { ask, createProductAdmin, type ProductAdmin } from "./product-admin";
import { createCustomer, keyOf, type Customer } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());

const file = "a".repeat(64);
const update = { name: "update", version: "0.2.0", sha256: file };

/** A customer with 40 devices that checked in just now, so that 5% are two devices. */
const withFleet = (work: (query: Query, admin: ProductAdmin, a: Customer) => Promise<void>) =>
  trial(pool, async (query) => {
    const admin = await createProductAdmin(query);
    const a = await createCustomer(query, "Customer A", "7302948156");
    await query("update public.devices set last_seen_at = null");
    await query(
      `insert into public.devices (entity_id, sequence, windows_name, windows_version, program_version, last_seen_at)
       select $1, app.next_number($1, 'device'), 'FLEET-' || n, '10.0.19045', '0.1.0', now() from generate_series(1, 40) n`,
      [a.id],
    );
    await work(query, admin, a);
  });

const start = (query: Query, admin: ProductAdmin, version = "0.2.0") =>
  ask(query, "rollout_start($1, $2, $3)", [admin.session, randomUUID(), { version, file_hash: file }]);
const page = (query: Query, admin: ProductAdmin) => ask<Row>(query, "console_rollout($1)", [admin.session]);
/** Every device checks in once. Answers with the ones that were told to update. */
const everyDeviceAsks = async (query: Query) =>
  (
    await query<{ id: string; commands: unknown[] }>(
      "select p.id, app.commands_for(p) as commands from public.devices p where p.windows_name like 'FLEET-%'",
    )
  ).filter((device) => device.commands.length);
/** These devices have installed the update and checked in again. */
const arrive = async (query: Query, devices: { id: string }[], version = "0.2.0") => {
  await query("update public.devices set program_version = $2, last_seen_at = now() where id = any ($1)", [
    devices.map((device) => device.id),
    version,
  ]);
  await query("select app.commands_for(p) from public.devices p where p.id = any ($1)", [
    devices.map((device) => device.id),
  ]);
};
const stop = (query: Query, device: { id: string }) =>
  query(
    `insert into public.device_events (entity_id, device_id, id, kind, happened_at)
     select entity_id, id, gen_random_uuid(), 'tamper', clock_timestamp() from public.devices where id = $1`,
    [device.id],
  );
const watch = (query: Query) => query("select app.job_rollout()");
const hoursLater = (query: Query, hours: number) =>
  query(
    `with moved as (
       update app.rollout_devices set given_at = given_at - $1 * interval '1 hour', arrived_at = arrived_at - $1 * interval '1 hour')
     update public.program_rollouts set clean_from = clean_from - $1 * interval '1 hour'`,
    [hours],
  );

describe("a new version of the program", () => {
  it("goes to 5% of the devices first, always the same ones, and to all after a clean day", async () => {
    await withFleet(async (query, admin) => {
      expect(await everyDeviceAsks(query)).toEqual([]);
      await start(query, admin);
      const first = await everyDeviceAsks(query);
      expect(first).toHaveLength(2);
      expect(first[0]!.commands).toEqual([update]);
      expect((await everyDeviceAsks(query)).map((device) => device.id).sort()).toEqual(
        first.map((device) => device.id).sort(),
      );
      await arrive(query, first);
      expect(await everyDeviceAsks(query)).toEqual([]);
      expect(await page(query, admin)).toMatchObject({
        version: "0.2.0",
        share: 5,
        state: "running",
        given: 2,
        arrived: 2,
        bad: 0,
      });

      await hoursLater(query, 23);
      await watch(query);
      expect(await page(query, admin)).toMatchObject({ share: 5 });
      await hoursLater(query, 1);
      await watch(query);
      expect(await page(query, admin)).toMatchObject({ share: 100, state: "running" });
      expect(await everyDeviceAsks(query)).toHaveLength(38);
    });
  });

  it("counts the clean day from the first device that has it, not from the start", async () => {
    await withFleet(async (query, admin) => {
      await start(query, admin);
      expect(await page(query, admin)).toMatchObject({ clean_since: null });
      // Chosen on Saturday, switched on again on Monday.
      await hoursLater(query, 40);
      await arrive(query, await everyDeviceAsks(query));
      await watch(query);
      expect(await page(query, admin)).toMatchObject({ share: 5, arrived: 2 });
      await hoursLater(query, 24);
      await watch(query);
      expect(await page(query, admin)).toMatchObject({ share: 100 });
    });
  });

  it("reaches a device in the answer to its check-in, until the device has it", async () => {
    await withFleet(async (query, admin, a) => {
      await query("update public.devices set last_seen_at = null");
      const checkIn = async (version: string) => {
        const [row] = await query<{ answer: Row }>("select public.device_check_in($1, 0, $2, now()) as answer", [
          keyOf("7302948156", "employee"),
          version,
        ]);
        return row!.answer;
      };
      expect(await checkIn("0.1.0")).not.toHaveProperty("commands");
      await start(query, admin);
      expect((await checkIn("0.1.0")).commands).toEqual([update]);
      expect((await checkIn("0.1.0")).commands).toEqual([update]);
      expect(await checkIn("0.2.0")).not.toHaveProperty("commands");
      expect(await page(query, admin)).toMatchObject({ given: 1, arrived: 1 });
      expect(a.id).toBeTruthy();
    });
  });

  it("keeps the file of the version that devices may still be getting", async () => {
    await withFleet(async (query, admin) => {
      const inUse = () => ask(query, "program_in_use()");
      await query("update public.program_rollouts set state = 'replaced' where state <> 'replaced'");
      expect(await inUse()).toBeNull();
      await start(query, admin);
      expect(await inUse()).toBe("0.2.0");
      await ask(query, "rollout_pause($1)", [admin.session]);
      expect(await inUse()).toBe("0.2.0");
      await start(query, admin, "0.3.0");
      expect(await inUse()).toBe("0.3.0");
    });
  });

  it("doesn't go to everyone when no device has taken it yet", async () => {
    await withFleet(async (query, admin) => {
      await start(query, admin);
      await hoursLater(query, 48);
      await watch(query);
      expect(await page(query, admin)).toMatchObject({ share: 5 });
    });
  });

  it("picks at least one device, also when none was online at the start", async () => {
    await withFleet(async (query, admin) => {
      await query("update public.devices set last_seen_at = null");
      await start(query, admin);
      expect(await everyDeviceAsks(query)).toEqual([]);
      await query("update public.devices set last_seen_at = now() where windows_name = 'FLEET-7'");
      await watch(query);
      expect(await everyDeviceAsks(query)).toHaveLength(1);
    });
  });

  it("stops by itself when more than 2% of the updated devices stop, and tells every Product Admin once", async () => {
    await withFleet(async (query, admin) => {
      await start(query, admin);
      const first = await everyDeviceAsks(query);
      await arrive(query, first);
      await stop(query, first[0]!);
      await watch(query);
      await watch(query);
      expect(await page(query, admin)).toMatchObject({ state: "stopped", bad: 1 });
      expect(await everyDeviceAsks(query)).toEqual([]);
      expect(await query("select admin_id, facts from app.outbox where event = 'rollout_stopped'")).toEqual([
        { admin_id: admin.id, facts: { version: "0.2.0", bad: 1, given: 2 } },
      ]);
      const log = await query("select admin_name, detail from public.platform_audit where action = 'Update stopped'");
      expect(log).toEqual([{ admin_name: "DayDesk", detail: "0.2.0: 1 of 2 devices stopped or went silent" }]);
    });
  });

  it("goes on when exactly 2% stop", async () => {
    await withFleet(async (query, admin, a) => {
      await query(
        `insert into public.devices (entity_id, sequence, windows_name, windows_version, program_version, last_seen_at)
         select $1, app.next_number($1, 'device'), 'FLEET-' || n, '10.0.19045', '0.1.0', now() from generate_series(41, 100) n`,
        [a.id],
      );
      await start(query, admin);
      await ask(query, "rollout_all($1)", [admin.session]);
      const all = await everyDeviceAsks(query);
      expect(all).toHaveLength(100);
      await arrive(query, all);
      await stop(query, all[0]!);
      await stop(query, all[1]!);
      await watch(query);
      expect(await page(query, admin)).toMatchObject({ state: "running", bad: 2 });
      await stop(query, all[2]!);
      await watch(query);
      expect(await page(query, admin)).toMatchObject({ state: "stopped", bad: 3 });
    });
  });

  it("counts a device that went silent right after it was told to update, not one that was switched off later", async () => {
    await withFleet(async (query, admin) => {
      await start(query, admin);
      const [one, two] = await everyDeviceAsks(query);
      await arrive(query, [one!, two!]);
      await hoursLater(query, 2);
      await query("update public.devices set last_seen_at = now() - interval '1 hour' where id = $1", [one!.id]);
      await query("update public.devices set last_seen_at = now() where id = $1", [two!.id]);
      await watch(query);
      expect(await page(query, admin)).toMatchObject({ state: "running", bad: 0 });
      await query("update public.devices set last_seen_at = now() - interval '119 minutes' where id = $1", [one!.id]);
      await watch(query);
      expect(await page(query, admin)).toMatchObject({ state: "stopped", bad: 1 });
    });
  });

  it("can be paused, and resumes on 5% with a new clean day", async () => {
    await withFleet(async (query, admin) => {
      await start(query, admin);
      const first = await everyDeviceAsks(query);
      await arrive(query, first);
      await stop(query, first[0]!);
      await watch(query);
      await ask(query, "rollout_resume($1)", [admin.session]);
      await watch(query);
      expect(await page(query, admin)).toMatchObject({ state: "running", share: 5, bad: 0 });
      await ask(query, "rollout_all($1)", [admin.session]);
      await ask(query, "rollout_pause($1)", [admin.session]);
      expect(await everyDeviceAsks(query)).toEqual([]);
      await hoursLater(query, 48);
      await watch(query);
      expect(await page(query, admin)).toMatchObject({ state: "paused" });
      await ask(query, "rollout_resume($1)", [admin.session]);
      expect(await page(query, admin)).toMatchObject({ state: "running", share: 5 });
      expect((await query("select action from public.platform_audit where action like 'Update %'")).length).toBe(6);
    });
  });

  it("never takes a device back to an older version, and a newer rollout replaces the one before", async () => {
    await withFleet(async (query, admin) => {
      await query("update public.devices set program_version = '0.10.0'");
      await start(query, admin);
      await ask(query, "rollout_all($1)", [admin.session]);
      expect(await everyDeviceAsks(query)).toEqual([]);
      await start(query, admin, "0.11.0");
      const told = await everyDeviceAsks(query);
      expect(told).toHaveLength(2);
      expect(told[0]!.commands).toEqual([{ ...update, version: "0.11.0" }]);
    });
  });

  it("refuses a wrong version, one that isn't newer, and a wrong fingerprint", async () => {
    await withFleet(async (query, admin) => {
      await start(query, admin);
      const refused = (typed: Row) =>
        asServer(query, () =>
          refusal(query, "select public.rollout_start($1, $2, $3)", [admin.session, randomUUID(), typed]),
        );
      expect(await refused({ version: "two", file_hash: file })).toBe("invalid: version");
      expect(await refused({ version: "0.2.0", file_hash: file })).toBe("duplicate: version");
      expect(await refused({ version: "0.1.9", file_hash: file })).toBe("duplicate: version");
      expect(await refused({ version: "0.3.0", file_hash: "abc" })).toBe("invalid: file_hash");
    });
  });
});
