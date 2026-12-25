import { randomUUID } from "node:crypto";
import { afterAll, expect, it } from "vitest";
import { as, createPool, type Query, type Row } from "./client";
import { orgA, withDevicesOn } from "./device-data";
import { asked, refused } from "./people-ask";
import { keyOf, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());
const withDevices = (work: (query: Query, a: Customer) => Promise<void>) => withDevicesOn(pool, work);

type Card = Row & { number: string; type: string; system: string; formSet: string | null; description: string | null };
const pageOf = (query: Query, person: Person, number = "DEV-002") =>
  asked<(Card & { hardware: Row | null }) | null>(query, person, "public.device_page($1, now())", [number]);
const describeIt = (query: Query, person: Person, device: string, description: string | null, form: string | null) =>
  asked(query, person, "public.device_describe($1, 'DEV-002', $2, $3)", [device, description, form]);
const tellHardware = (query: Query, form: string) =>
  as(query, null, () =>
    query("select public.device_upload_batch(device_key => $1, batch_id => $2, events => '[]', hardware => $3)", [
      keyOf(orgA, "stores"),
      randomUUID(),
      JSON.stringify({ windows: "Windows 11 Pro", form }),
    ]),
  );

it("a device is a computer with Windows, with no words of an Admin yet", async () => {
  await withDevices(async (query, a) => {
    const none = { type: "computer", system: "windows", formSet: null, description: null };
    expect(await pageOf(query, a.people.admin)).toMatchObject(none);
    const list = await asked<{ places: { devices: Card[] }[] }>(query, a.people.admin, "public.devices_page()");
    expect(list.places.flatMap(({ devices }) => devices).find(({ number }) => number === "DEV-002")).toMatchObject(
      none,
    );
  });
});

it("an Admin's words stay when the program tells its hardware again, and can be taken back", async () => {
  await withDevices(async (query, a) => {
    const { admin } = a.people;
    await tellHardware(query, "desktop");
    await describeIt(query, admin, a.devices.stores, "  Front desk,\n billing ", "laptop");
    const said = { description: "Front desk, billing", formSet: "laptop" };
    expect(await pageOf(query, admin)).toMatchObject({ ...said, hardware: { form: "desktop" } });
    await tellHardware(query, "mini");
    expect(await pageOf(query, admin)).toMatchObject({ ...said, hardware: { form: "mini" } });

    const found = await asked<{ devices: { listed: Row[] } }>(query, admin, "public.search_all($1)", ["BILLING"]);
    expect(found.devices.listed).toMatchObject([{ number: "DEV-002", description: "Front desk, billing" }]);
    // The network page needs both: what an Admin says also counts for a time when nothing was collected.
    await query(
      `insert into public.network_events (entity_id, device_id, location_id, area_id, sent_id, kind, name, started_at)
         select entity_id, id, location_id, area_id, gen_random_uuid(), 'cable', 'DESK', now() from public.devices where id = $1`,
      [a.devices.stores],
    );
    const network = await asked<{ rows: Row[] }>(query, admin, "public.network_log()");
    expect(network.rows.find(({ device }) => device === "DEV-002")).toMatchObject({ form: "mini", form_set: "laptop" });
    const report = await asked<{ rows: Row[] }>(query, admin, "public.report_run('devices', '{}')");
    expect(report.rows.find(({ device }) => device === "DEV-002")).toMatchObject({
      ...{ form: "laptop", description: "Front desk, billing" },
    });

    await describeIt(query, admin, a.devices.stores, " ", "");
    expect(await pageOf(query, admin)).toMatchObject({ description: null, formSet: null });
    const trail = await query("select detail, before_after from public.audit_log where action = $1", [
      "Device details changed",
    ]);
    expect(trail).toHaveLength(2);
    expect(trail).toContainEqual({
      detail: "DEV-002",
      before_after: {
        before: { description: null, desktop_or_laptop: null },
        after: { description: "Front desk, billing", desktop_or_laptop: "laptop" },
      },
    });
  });
});

it("needs the right to manage devices, a device that the person sees, and words that fit", async () => {
  await withDevices(async (query, a) => {
    const { admin, lead } = a.people;
    const { stores } = a.devices;
    const said = (person: Person, ...values: unknown[]) =>
      refused(query, person, "public.device_describe($1, 'DEV-002', $2, $3)", values);
    expect(await said(lead, stores, "Mine", null)).toContain("forbidden");
    expect(await said(admin, randomUUID(), "Nobody's", null)).toContain("not_found");
    expect(await said(admin, stores, "x".repeat(121), null)).toContain("invalid");
    expect(await said(admin, stores, null, "server")).toContain("invalid");
  });
});

it("a mobile phone is no desktop or laptop, and has no Windows", async () => {
  await withDevices(async (query, a) => {
    const change = (what: string) =>
      query(`update public.devices set ${what} where id = $1`, [a.devices.stores]).then(
        () => "done",
        (problem: Error) => problem.message,
      );
    await query("savepoint before");
    expect(await change("type = 'mobile_phone'")).toContain("devices_system_of_type");
    await query("rollback to savepoint before");
    expect(await change("type = 'mobile_phone', system = 'android', form = 'laptop'")).toContain(
      "devices_form_of_computers",
    );
    await query("rollback to savepoint before");
    expect(await change("type = 'mobile_phone', system = 'android'")).toBe("done");
  });
});
