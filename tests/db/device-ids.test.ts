import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { as, createPool, hash, type Query, type Row } from "./client";
import { account, forSeveral, inScope, orgA, withPcsOn } from "./device-data";
import { asked, refused, withTwoCustomers } from "./people-ask";
import { codeOf, createCustomer, keyOf, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());
const withPcs = (work: (query: Query, a: Customer) => Promise<void>) => withPcsOn(pool, work);

/** What the program sends of the PC's serial numbers. The numbers themselves never leave the PC. */
const identity = (box: string, parts = ["system", "board", "serial", "network"]) =>
  Object.fromEntries(parts.map((part) => [part, hash(`${part} of ${box}`)]));
const uuid = "4C4C4544-0042-3510-8054-B7C04F4D3233";
const tower = { windows: "Windows 11 Pro", make: "Dell", model: "OptiPlex 7010", memoryMb: 16384 };
const tell = (query: Query, key: string, hardware: Row) =>
  as(query, null, () =>
    query("select public.device_upload_batch(device_key => $1, batch_id => $2, events => '[]', hardware => $3)", [
      key,
      randomUUID(),
      JSON.stringify(hardware),
    ]),
  );
const tellOf = (query: Query, pc: string, box: string | null, more: Row = {}, org = orgA) =>
  tell(query, keyOf(org, pc), { ...tower, ...(box && { identity: identity(box) }), ...more });

type Page = Row & {
  deviceNumber: string | null;
  hardware: Row | null;
  isNow: string | null;
  installedAgain: boolean;
  maybe: string | null;
};
const pageOf = (query: Query, person: Person, number: string) =>
  asked<Page | null>(query, person, "public.pc_page($1, now())", [number]);
const idOf = async (query: Query, a: Customer, number: string) =>
  (await pageOf(query, a.people.admin, number))!.deviceNumber;

/** What is kept of its parts. */
const partsOf = async (query: Query, pc: string) => {
  const [row] = await query<{ parts: (string | null)[] }>(
    "select d.parts from app.machines d join public.pcs p on p.machine_id = d.id where p.id = $1",
    [pc],
  );
  return row!.parts;
};

/** DayDesk is installed on a PC. Nobody has set it up yet. */
async function install(query: Query, name: string, parts: Row | null = null, org = orgA) {
  const [joined] = await as(query, null, () =>
    query<{ reply: { device_key: string } }>(
      "select public.device_enrol($1, $2, $3, 'Windows 11 Pro', '0.1.12', $4) as reply",
      [randomUUID(), codeOf(org), name, parts && JSON.stringify(parts)],
    ),
  );
  const key = joined!.reply.device_key;
  const [pc] = await query<{ id: string; number: string }>(
    `select p.id, p.number from public.pcs p join public.device_keys k on k.pc_id = p.id
     where k.key_hash = app.fingerprint($1)`,
    [key],
  );
  return { ...pc!, key };
}
/** The same, set up for the front desk. */
async function join(query: Query, a: Customer, name: string, parts: Row | null = null) {
  const pc = await install(query, name, parts);
  await query(
    `update public.pcs set seat_state = 'ok', pc_use = 'shared', ownership = 'company', location_id = $2, area_id = $3
     where id = $1`,
    [pc.id, a.locations.head, a.areas.stores],
  );
  return pc;
}
const checkIn = (query: Query, key: string) =>
  as(query, null, () =>
    query(
      "select public.device_check_in(device_key => $1, settings_version => null, program_version => '0.1.12', pc_clock => now())",
      [key],
    ),
  );
const same = (query: Query, person: Person, pc: string, answer: boolean | null) =>
  asked(query, person, "public.pc_is_same($1, $2)", [pc, answer]);
const listed = async (query: Query, person: Person) =>
  (await asked<{ places: { pcs: Page[] }[] }>(query, person, "public.pcs_page()")).places.flatMap(({ pcs }) => pcs);
const seen = (query: Query, pc: string, ago = "0 minutes") =>
  query("update public.pcs set last_seen_at = clock_timestamp() - $2::interval where id = $1", [pc, ago]);
const remove = (query: Query, pc: string) => query("select app.retire_pc(p) from public.pcs p where p.id = $1", [pc]);
/** All of this happens in one transaction, where time stands still. So a PC joined some time ago. */
const joinedAgo = (query: Query, pc: string, ago: string) =>
  query("update public.pcs set created_at = now() - $2::interval where id = $1", [pc, ago]);

describe("the device ID of a PC", () => {
  it("is 16 digits, given once with the first news of its hardware, and stays", async () => {
    await withPcs(async (query, a) => {
      expect(await idOf(query, a, "PC-001")).toBeNull();
      await tellOf(query, "employee", null);
      const first = await idOf(query, a, "PC-001");
      expect(first).toMatch(/^[1-9]\d{15}$/);
      await tellOf(query, "employee", null, { memoryMb: 32768 });
      // A newer version of the program tells more, and the PC is still the same.
      await tellOf(query, "employee", "box 1");
      await tellOf(query, "employee", "box 1", { model: "OptiPlex 7020" });
      expect(await idOf(query, a, "PC-001")).toBe(first);
      await tellOf(query, "stores", "box 2");
      expect(await idOf(query, a, "PC-002")).not.toBe(first);
      expect(await idOf(query, a, "PC-003")).toBeNull();
    });
  });

  it("comes back when the same PC is connected again, after a removal and without one", async () => {
    await withPcs(async (query, a) => {
      await joinedAgo(query, a.pcs.stores, "3 days");
      await tellOf(query, "stores", "box 2");
      const first = await idOf(query, a, "PC-002");
      await remove(query, a.pcs.stores);
      const again = await join(query, a, "FRONT-DESK");
      expect(again.number).toBe("PC-004");
      await tell(query, again.key, { ...tower, identity: identity("box 2") });
      expect(await idOf(query, a, "PC-004")).toBe(first);
      // Windows was put on it afresh, and nobody removed DayDesk before.
      await joinedAgo(query, again.id, "2 days");
      await seen(query, again.id, "1 day");
      const third = await join(query, a, "DESKTOP-NEW");
      await tell(query, third.key, { ...tower, identity: identity("box 2") });
      expect(await idOf(query, a, "PC-005")).toBe(first);
      const [{ detail }] = (await query(
        "select detail from public.audit_log where target_id = $1 and action = 'PC recognised'",
        [third.id],
      )) as [{ detail: string }];
      expect(detail).toBe("PC-005 is the PC that was PC-002, PC-004");
    });
  });

  it("comes back at the install, before anyone sets the PC up, and there is one PC with one history", async () => {
    // Someone works on a PC for three years and leaves. Windows is put on it afresh, and someone else gets it.
    await withPcs(async (query, a) => {
      const { admin, employee, outsider } = a.people;
      const pc = a.pcs.employee;
      await query("delete from public.pc_assignments where pc_id = $1", [pc]);
      await query(
        `insert into public.pc_assignments (entity_id, pc_id, pc_use, ownership, person_id, location_id, area_id, starts_at)
         select entity_id, id, pc_use, ownership, person_id, location_id, area_id, now() - interval '3 years'
         from public.pcs where id = $1`,
        [pc],
      );
      await joinedAgo(query, pc, "3 years");
      await tellOf(query, "employee", "box 1", { form: "laptop" });
      const first = await idOf(query, a, "PC-001");
      await seen(query, pc, "9 days");
      const before = (await listed(query, admin)).length;

      const again = await install(query, "LAPTOP-NEW", identity("box 1"));
      expect(again.number).toBe("PC-004");
      expect(await pageOf(query, admin, "PC-004")).toMatchObject({ deviceNumber: first, isNow: null, maybe: null });
      const numbers = (await listed(query, admin)).map(({ number }) => number);
      expect(numbers).toContain("PC-004");
      expect(numbers).not.toContain("PC-001");
      expect(numbers).toHaveLength(before);
      expect(await pageOf(query, admin, "PC-001")).toMatchObject({
        ...{ deviceNumber: first, isNow: "PC-004", installedAgain: true, keyCancelled: false },
      });

      await asked(query, admin, "public.pc_assign($1, 'personal', 'company', $2, null, null)", [again.id, outsider.id]);
      await tell(query, again.key, { ...tower, form: "laptop", identity: identity("box 1") });
      expect(await idOf(query, a, "PC-004")).toBe(first);
      type Spell = Row & { person: string; from: string; to: string | null };
      const { people } = await asked<{ people: Spell[] }>(query, admin, "public.pc_history('PC-004')");
      expect(people.map(({ person, pc, to }) => [person, pc, to === null])).toEqual([
        ["outsider Test", "PC-004", true],
        ["employee Test", "PC-001", false],
      ]);
      const days = (moment: string) => Math.round((Date.now() - Date.parse(moment)) / 86_400_000);
      expect(days(people[1]!.from)).toBeGreaterThan(1090);
      // Until it was last in contact, not until the day of the new install.
      expect(days(people[1]!.to!)).toBe(9);
      expect(days(people[0]!.from)).toBe(0);
      expect(employee.id).not.toBe(outsider.id);
    });
  });

  it("is a new one at the install when nothing is the same, and its codes aren't kept before the set-up", async () => {
    await withPcs(async (query, a) => {
      await tellOf(query, "stores", "box 2");
      const other = await install(query, "OTHER", identity("box 3"));
      expect(await pageOf(query, a.people.admin, other.number)).toMatchObject({
        ...{ deviceNumber: expect.stringMatching(/^\d{16}$/), maybe: null },
      });
      expect(await idOf(query, a, other.number)).not.toBe(await idOf(query, a, "PC-002"));
      expect(await partsOf(query, other.id)).toEqual([null, null, null, null]);
      // A program that says nothing of itself waits for its set-up.
      const silent = await install(query, "SILENT");
      expect(await idOf(query, a, silent.number)).toBeNull();
    });
  });

  it("is an Admin's to say when one part is the same and another isn't, as after a new main board", async () => {
    await withPcs(async (query, a) => {
      const { admin, lead } = a.people;
      await joinedAgo(query, a.pcs.stores, "3 days");
      await tellOf(query, "stores", "box 2");
      await seen(query, a.pcs.stores, "2 days");
      const first = await idOf(query, a, "PC-002");
      const board = { ...identity("box 9"), network: identity("box 2").network };
      const mended = await install(query, "MENDED", board);
      const made = (await pageOf(query, admin, mended.number))!;
      expect(made.maybe).toBe("PC-002");
      expect(made.deviceNumber).not.toBe(first);
      // The earlier one stays as it is until someone answers.
      expect((await pageOf(query, admin, "PC-002"))!.removedAt).toBeNull();

      expect(await refused(query, lead, "public.pc_is_same($1, true)", [mended.id])).toContain("forbidden");
      expect(await refused(query, admin, "public.pc_is_same($1, null)", [mended.id])).toContain("invalid");
      await same(query, admin, mended.id, true);
      expect(await pageOf(query, admin, mended.number)).toMatchObject({ deviceNumber: first, maybe: null });
      expect(await pageOf(query, admin, "PC-002")).toMatchObject({ isNow: mended.number, installedAgain: true });
      expect(await query("select from app.machines where number = $1", [made.deviceNumber])).toEqual([]);
      expect(await refused(query, admin, "public.pc_is_same($1, true)", [mended.id])).toContain("not_found");
    });
  });

  it("isn't asked about again once an Admin said that it is another PC", async () => {
    await withPcs(async (query, a) => {
      const { admin } = a.people;
      await joinedAgo(query, a.pcs.stores, "3 days");
      await tellOf(query, "stores", "box 2");
      await seen(query, a.pcs.stores, "2 days");
      const board = { serial: identity("box 2").serial };
      const other = await join(query, a, "OTHER", board);
      expect((await pageOf(query, admin, other.number))!.maybe).toBe("PC-002");
      const made = await idOf(query, a, other.number);
      await same(query, admin, other.id, false);
      await tell(query, other.key, { ...tower, identity: board });
      expect(await pageOf(query, admin, other.number)).toMatchObject({ maybe: null, deviceNumber: made });
      expect((await pageOf(query, admin, "PC-002"))!.removedAt).toBeNull();
    });
  });

  it("is never another PC's that is in contact, whatever its maker wrote into both", async () => {
    await withPcs(async (query, a) => {
      await joinedAgo(query, a.pcs.stores, "3 days");
      await tellOf(query, "stores", "box 2");
      await seen(query, a.pcs.stores);
      const twin = await join(query, a, "TWIN", identity("box 2"));
      await tell(query, twin.key, { ...tower, identity: identity("box 2") });
      const one = await idOf(query, a, "PC-002");
      const page = (await pageOf(query, a.people.admin, twin.number))!;
      expect(page).toMatchObject({ deviceNumber: expect.stringMatching(/^\d{16}$/), maybe: null });
      expect(page.deviceNumber).not.toBe(one);
      await tellOf(query, "stores", "box 2", { memoryMb: 8192 });
      expect(await idOf(query, a, "PC-002")).toBe(one);
      expect(await idOf(query, a, twin.number)).toBe(page.deviceNumber);
    });
  });

  it("goes back to the earlier PC, with its set-up, when that one turns out to be on as well", async () => {
    await withPcs(async (query, a) => {
      const { admin } = a.people;
      await joinedAgo(query, a.pcs.employee, "3 days");
      await tellOf(query, "employee", "box 1");
      const was = (await pageOf(query, admin, "PC-001"))!;
      await seen(query, a.pcs.employee, "2 days");
      const twin = await join(query, a, "TWIN", identity("box 1"));
      expect(await idOf(query, a, twin.number)).toBe(was.deviceNumber);
      expect((await pageOf(query, admin, "PC-001"))!.removedAt).not.toBeNull();
      await checkIn(query, keyOf(orgA, "employee"));
      expect(await pageOf(query, admin, "PC-001")).toMatchObject({
        ...{ deviceNumber: was.deviceNumber, removedAt: null, isNow: null, seat: "ok" },
        ...{ person: was.person, area: was.area, use: was.use, ownership: was.ownership },
      });
      await tell(query, twin.key, { ...tower, identity: identity("box 1") });
      const page = (await pageOf(query, admin, twin.number))!;
      expect(page.maybe).toBeNull();
      expect(page.deviceNumber).toMatch(/^\d{16}$/);
      expect(page.deviceNumber).not.toBe(was.deviceNumber);
    });
  });

  it("comes back with its seat, and the later one waits, when there is no seat for both", async () => {
    await withPcs(async (query, a) => {
      const { admin } = a.people;
      await joinedAgo(query, a.pcs.employee, "3 days");
      await tellOf(query, "employee", "box 1");
      await seen(query, a.pcs.employee, "2 days");
      const twin = await install(query, "TWIN", identity("box 1"));
      await asked(query, admin, "public.pc_assign($1, 'shared', 'company', null, $2, null)", [twin.id, a.areas.stores]);
      // Exactly as many as are in use now, with the later one.
      await query(
        `update public.subscriptions s set pc_seats = (select count(*) from public.pcs p
           where p.entity_id = s.entity_id and p.seat_state = 'ok') where s.entity_id = $1`,
        [a.id],
      );
      await checkIn(query, keyOf(orgA, "employee"));
      expect(await pageOf(query, admin, "PC-001")).toMatchObject({ seat: "ok", person: "employee Test" });
      expect(await pageOf(query, admin, twin.number)).toMatchObject({ seat: "waiting", use: "shared" });
      const open = await query(
        "select person_id, starts_at <= now() - interval '1 day' as since from public.pc_assignments where pc_id = $1 and ends_at is null",
        [a.pcs.employee],
      );
      // What it kept while it was out of contact is still that person's.
      expect(open).toEqual([{ person_id: a.people.employee.id, since: true }]);
    });
  });

  it("stays when only one part is read, or read differently", async () => {
    await withPcs(async (query, a) => {
      await tellOf(query, "stores", "box 2");
      const first = await idOf(query, a, "PC-002");
      const kept = await partsOf(query, a.pcs.stores);
      await tellOf(query, "stores", null, { identity: { network: hash("a new card") } });
      expect(await idOf(query, a, "PC-002")).toBe(first);
      expect(await partsOf(query, a.pcs.stores)).toEqual(kept);
      // With the others beside it, the new card is believed.
      await tellOf(query, "stores", null, { identity: { ...identity("box 2"), network: hash("a new card") } });
      expect(await idOf(query, a, "PC-002")).toBe(first);
      const now = await partsOf(query, a.pcs.stores);
      expect([now.slice(0, 3), now[3] === kept[3]]).toEqual([kept.slice(0, 3), false]);
    });
  });

  it("closes a removal that was asked for on the PC before it was installed again", async () => {
    await withPcs(async (query, a) => {
      await joinedAgo(query, a.pcs.stores, "3 days");
      await tellOf(query, "stores", "box 2");
      await seen(query, a.pcs.stores, "2 days");
      const [asking] = await query<{ id: string }>(
        `insert into public.uninstall_requests (id, entity_id, sequence, pc_id, typed_number, approver_id, state, approved_at)
         values (gen_random_uuid(), $1, 900, $2, '1', $3, 'approved', now()) returning id`,
        [a.id, a.pcs.stores, a.people.admin.id],
      );
      await install(query, "AGAIN", identity("box 2"));
      expect(await query("select state from public.uninstall_requests where id = $1", [asking!.id])).toEqual([
        { state: "refused" },
      ]);
    });
  });

  it("is another one when the disk with DayDesk moves into another PC", async () => {
    await withPcs(async (query, a) => {
      await tellOf(query, "stores", "box 2");
      const first = await idOf(query, a, "PC-002");
      await tellOf(query, "stores", "box 9");
      expect(await idOf(query, a, "PC-002")).not.toBe(first);
      await tellOf(query, "stores", "box 2");
      expect(await idOf(query, a, "PC-002")).toBe(first);
    });
  });

  it("tells one company nothing about a PC that another company had", async () => {
    await withTwoCustomers(pool)(async (query, a, b) => {
      const [first, second] = await Promise.all(
        [a, b].map(
          async ({ id }) => (await query("select org_id from public.entities where id = $1", [id]))[0]!.org_id,
        ),
      );
      await tellOf(query, "stores", "box 2", {}, first as string);
      await remove(query, a.pcs.stores);
      await tellOf(query, "stores", "box 2", {}, second as string);
      const [mine, theirs] = [await idOf(query, a, "PC-002"), await idOf(query, b, "PC-002")];
      expect(mine).toMatch(/^\d{16}$/);
      expect(theirs).toMatch(/^\d{16}$/);
      expect(theirs).not.toBe(mine);
      // What is kept of the serial numbers can't be compared either.
      const [ours, others] = [await partsOf(query, a.pcs.stores), await partsOf(query, b.pcs.stores)];
      expect(ours).toHaveLength(4);
      for (const part of [...ours, ...Object.values(identity("box 2"))]) expect(others).not.toContain(part);
    });
  });

  it("knows nothing of the hardware of an employee's own PC, which only keeps its number", async () => {
    await withPcs(async (query, a) => {
      await tellOf(query, "employee", "box 1", { form: "laptop", uuid });
      const number = await idOf(query, a, "PC-001");
      const prints = () => partsOf(query, a.pcs.employee);
      const nothing = [null, null, null, null];
      expect(await prints()).not.toEqual(nothing);
      await query("update public.pcs set ownership = 'employee' where id = $1", [a.pcs.employee]);
      expect(await prints()).toEqual(nothing);
      await tellOf(query, "employee", "box 1", { form: "laptop" });
      expect(await prints()).toEqual(nothing);
      const page = (await pageOf(query, a.people.admin, "PC-001"))!;
      const { form, make, uuid: kept } = page.hardware!;
      expect([page.deviceNumber, form, make, kept]).toEqual([number, null, null, null]);
      expect(
        await query("select from public.pc_hardware where pc_id = $1 and uuid is not null", [a.pcs.employee]),
      ).toEqual([]);
    });
  });

  it("isn't stopped by an identity that makes no sense", async () => {
    await withPcs(async (query, a) => {
      for (const nonsense of ["x", [], null, 7, { system: "PF3XYZ12", board: 5, serial: null }]) {
        await tellOf(query, "stores", null, { identity: nonsense });
        expect(await partsOf(query, a.pcs.stores)).toEqual([null, null, null, null]);
      }
      expect(await idOf(query, a, "PC-002")).toMatch(/^\d{16}$/);
    });
  });

  it("is shown on the PC's own page alone, and the search finds the PC by it", async () => {
    await withPcs(async (query, a) => {
      await tellOf(query, "stores", "box 2", { form: "desktop", uuid });
      const { admin } = a.people;
      const number = (await idOf(query, a, "PC-002"))!;
      const report = await asked<{ rows: Row[] }>(query, admin, "public.report_run('pcs', '{}')");
      expect(report.rows.find(({ pc }) => pc === "PC-002")).toMatchObject({ form: "desktop" });
      const elsewhere = [
        report,
        await listed(query, admin),
        await asked(query, admin, "public.network_log()"),
        await asked(query, admin, "public.pc_history('PC-002')"),
        await asked(query, admin, "public.search_all('PC-002')"),
      ];
      expect(JSON.stringify(elsewhere)).toContain("PC-002");
      expect(JSON.stringify(elsewhere)).not.toContain(number);
      expect(JSON.stringify(elsewhere)).not.toContain(uuid);
      const grouped = number.replace(/(\d{4})(?=\d)/g, "$1 ");
      for (const words of [number, grouped, number.slice(-6)])
        expect(await asked(query, admin, "public.search_all($1)", [words]), words).toMatchObject({
          pcs: { listed: [{ number: "PC-002" }] },
        });
      expect(await asked(query, admin, "public.search_all($1)", [number.slice(2, 10)])).toMatchObject({
        pcs: { found: 0 },
      });
    });
  });
});

it("nothing of its parts is kept when an Admin says that an employee's own PC was the company's before", async () => {
  await withPcs(async (query, a) => {
    const { admin, employee } = a.people;
    await joinedAgo(query, a.pcs.stores, "3 days");
    await tellOf(query, "stores", "box 2", { form: "laptop", uuid });
    await seen(query, a.pcs.stores, "2 days");
    const sold = await install(query, "SOLD", { serial: identity("box 2").serial });
    await asked(query, admin, "public.pc_assign($1, 'personal', 'employee', $2, null, array['asha'])", [
      ...[sold.id, employee.id],
    ]);
    await same(query, admin, sold.id, true);
    expect(await partsOf(query, sold.id)).toEqual([null, null, null, null]);
    expect(
      await query("select from public.pc_hardware where pc_id = any ($1) and num_nonnulls(uuid, form) > 0", [
        [sold.id, a.pcs.stores],
      ]),
    ).toEqual([]);
  });
});

it("One PC says that the notice is confirmed only for the text that the PC shows now", async () => {
  await withPcs(async (query, a) => {
    const confirmed = async () => (await pageOf(query, a.people.admin, "PC-001"))!.noticeAt;
    const confirm = (version: number) =>
      query(
        `insert into public.notice_confirmations (entity_id, pc_id, id, person_id, account_name, notice_version, confirmed_at)
         values ($1, $2, gen_random_uuid(), $3, 'asha', $4, now())`,
        [a.id, a.pcs.employee, a.people.employee.id, version],
      );
    await query("delete from public.notice_confirmations where pc_id = $1", [a.pcs.employee]);
    await query("update public.pcs set program_version = '0.1.11' where id = $1", [a.pcs.employee]);
    await confirm(1);
    expect(await confirmed()).not.toBeNull();
    await query("update public.pcs set program_version = '0.1.12' where id = $1", [a.pcs.employee]);
    expect(await confirmed()).toBeNull();
    await confirm(2);
    expect(await confirmed()).not.toBeNull();
  });
});

describe("the UUID of a PC", () => {
  it("is kept as its maker gave it, without looking like a change, and not when it was never filled in", async () => {
    await withPcs(async (query, a) => {
      await query("delete from public.pc_hardware where pc_id = $1", [a.pcs.stores]);
      const hardware = async () => (await pageOf(query, a.people.admin, "PC-002"))!.hardware!;
      await tellOf(query, "stores", null);
      expect((await hardware()).uuid).toBeNull();
      await tellOf(query, "stores", null, { uuid: uuid.toLowerCase() });
      expect(await hardware()).toMatchObject({ uuid, changedAt: null });
      for (const filler of [
        "00000000-0000-0000-0000-000000000000",
        "FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF",
        "none",
        7,
      ]) {
        await query("delete from public.pc_hardware where pc_id = $1", [a.pcs.stores]);
        await tellOf(query, "stores", null, { uuid: filler });
        expect((await hardware()).uuid, String(filler)).toBeNull();
      }
    });
  });
});

describe("the type of a PC", () => {
  it("is kept when the PC tells it, without looking like a change of its hardware", async () => {
    await withPcs(async (query, a) => {
      await query("delete from public.pc_hardware where pc_id = $1", [a.pcs.stores]);
      const hardware = async () => (await pageOf(query, a.people.admin, "PC-002"))!.hardware!;
      await tellOf(query, "stores", null);
      expect((await hardware()).form).toBeNull();
      await tellOf(query, "stores", null, { form: "all_in_one" });
      expect(await hardware()).toMatchObject({ form: "all_in_one", changedAt: null });
      // Once it can't say it, or says nonsense, it is still what it was.
      await tellOf(query, "stores", null, { form: "spaceship" });
      expect(await hardware()).toMatchObject({ form: "all_in_one", changedAt: null });
      await tellOf(query, "stores", null, { form: "spaceship", model: "Another" });
      expect((await hardware()).form).toBeNull();
    });
  });
});

describe("the history of a PC", () => {
  type Spell = Row & { person: string | null; pc: string; to: string | null; active: number };
  type History = { joins: Row[]; people: Spell[]; more: boolean; since: string; counted_from: string | null };
  const history = (query: Query, person: Person, number: string) =>
    asked<History | null>(query, person, "public.pc_history($1)", [number]);
  const began = Date.now();
  const hoursAgo = (hours: number) => new Date(began - hours * 3_600_000).toISOString();
  /** Who had the PC, from and to how many hours ago. */
  const had = (query: Query, a: Customer, pc: string, person: Person | null, from: number, to: number | null) =>
    query(
      `insert into public.pc_assignments (entity_id, pc_id, pc_use, ownership, person_id, location_id, area_id, starts_at, ends_at)
       values ($1, $2, $3, 'company', $4, $5, $6, $7, $8)`,
      [
        ...[a.id, pc, person ? "personal" : "shared", person?.id ?? null, a.locations.head, a.areas.stores],
        hoursAgo(from),
        to === null ? null : hoursAgo(to),
      ],
    );
  const worked = (query: Query, a: Customer, pc: string, person: Person | null, ago: number, minutes: number) =>
    query(
      `insert into public.activity_minutes (entity_id, pc_id, person_id, location_id, area_id, minute_at, state)
       select $1, $2, $3, $4, $5, date_trunc('minute', $6::timestamptz) + n * interval '1 minute',
         case when n % 5 = 4 then 'idle' else 'active' end from generate_series(0, $7::int - 1) n`,
      [a.id, pc, person?.id ?? null, a.locations.head, a.areas.stores, hoursAgo(ago), minutes],
    );

  it("names who had it, from when to when, how long they worked on it and when last", async () => {
    await withPcs(async (query, a) => {
      const { admin, employee, outsider } = a.people;
      await query("delete from public.activity_minutes where pc_id = $1", [a.pcs.employee]);
      await query("delete from public.pc_assignments where pc_id = $1", [a.pcs.employee]);
      await had(query, a, a.pcs.employee, outsider, 90, 60);
      await had(query, a, a.pcs.employee, null, 60, 50);
      // Moved to another Area in between, which makes no second line.
      await had(query, a, a.pcs.employee, employee, 50, 20);
      await had(query, a, a.pcs.employee, employee, 20, null);
      await worked(query, a, a.pcs.employee, outsider, 80, 10);
      await worked(query, a, a.pcs.employee, employee, 30, 15);
      await worked(query, a, a.pcs.employee, employee, 3, 5);
      const { people, joins, more, counted_from } = (await history(query, admin, "PC-001"))!;
      expect(more).toBe(false);
      expect(people).toMatchObject([
        { person: "employee Test", kind: "person", pc: "PC-001", to: null, active: 16 },
        { person: null, kind: "shared", active: 0, last: null },
        { person: "outsider Test", active: 8 },
      ]);
      expect(Date.parse(people[0]!.from as string)).toBeCloseTo(Date.parse(hoursAgo(50)), -5);
      expect(Date.parse(people[2]!.to as string)).toBeCloseTo(Date.parse(hoursAgo(60)), -5);
      expect(Date.parse(people[0]!.last as string)).toBeGreaterThan(Date.parse(hoursAgo(3)));
      expect(Math.abs(Date.parse(counted_from!) - Date.parse(hoursAgo(80)))).toBeLessThan(90_000);
      expect(joins).toMatchObject([{ pc: "PC-001", name: "TEST-01", removed_at: null }]);
    });
  });

  it("names each Windows account's person on a Multi-user PC", async () => {
    await withPcs(async (query, a) => {
      await forSeveral(query, a);
      await account(query, a, a.pcs.stores, "asha", a.people.employee);
      const { people } = (await history(query, a.people.admin, "PC-002"))!;
      expect(people).toMatchObject([{ kind: "account", account: "asha", person: "employee Test", to: null }]);
    });
  });

  it("goes back to when the same PC had another number", async () => {
    await withPcs(async (query, a) => {
      await joinedAgo(query, a.pcs.employee, "40 days");
      await tellOf(query, "employee", "box 1");
      await remove(query, a.pcs.employee);
      const again = await join(query, a, "FRONT-DESK");
      await tell(query, again.key, { ...tower, identity: identity("box 1") });
      const { joins, people, since } = (await history(query, a.people.admin, again.number))!;
      expect(joins).toMatchObject([
        { pc: again.number, name: "FRONT-DESK", removed_at: null },
        { pc: "PC-001", name: "TEST-01", removed_at: expect.any(String) },
      ]);
      expect(people.map(({ pc, person }) => [pc, person])).toEqual([
        [again.number, null],
        ["PC-001", "employee Test"],
      ]);
      expect(since).toBe(joins[1]!.joined_at);
    });
  });

  it("names nobody whom the reader doesn't see, and says nothing about a PC they don't see", async () => {
    await withPcs(async (query, a) => {
      const { lead, manager, employee, outsider } = a.people;
      await query("delete from public.pc_assignments where pc_id = $1", [a.pcs.employee]);
      await had(query, a, a.pcs.employee, outsider, 90, 60);
      await had(query, a, a.pcs.employee, employee, 60, null);
      await joinedAgo(query, a.pcs.employee, "10 days");
      const { people } = (await history(query, lead, "PC-001"))!;
      expect(people.map(({ person }) => person)).toEqual(["employee Test"]);
      expect(await history(query, lead, "PC-002")).toBeNull();
      await inScope(query, a, lead, a.areas.stores);
      expect((await history(query, lead, "PC-002"))!.people).toMatchObject([{ kind: "shared" }]);
      expect(await refused(query, employee, "public.pc_history('PC-001')")).toContain("forbidden");
      expect(await history(query, manager, "PC-404")).toBeNull();
    });
  });

  it("opens quickly for a PC of three years", async () => {
    await withPcs(async (query, a) => {
      await query("select app.make_slices((now() - interval '37 months')::date, now()::date)");
      await query("set local session_replication_role = replica");
      await query("delete from public.pc_assignments where pc_id = $1", [a.pcs.employee]);
      await had(query, a, a.pcs.employee, a.people.employee, 3 * 365 * 24, null);
      await query("delete from public.activity_minutes where pc_id = $1", [a.pcs.employee]);
      await query(
        `insert into public.activity_minutes (entity_id, pc_id, person_id, location_id, area_id, minute_at, state)
         select $1, $2, $3, $4, $5, date_trunc('day', now()) - day * interval '1 day' + n * interval '1 minute', 'active'
         from generate_series(1, 1050) day, generate_series(1, 300) n`,
        [a.id, a.pcs.employee, a.people.employee.id, a.locations.head, a.areas.stores],
      );
      await query("set local session_replication_role = origin");
      await query("analyze public.activity_minutes");
      const start = performance.now();
      const { people } = (await history(query, a.people.admin, "PC-001"))!;
      expect(performance.now() - start).toBeLessThan(600);
      expect(people).toMatchObject([{ active: 315_000 }]);
    });
  }, 60_000);
});

it("the notice names the new code only to a program that sends it", async () => {
  await withPcs(async (query, a) => {
    const version = async (program: string) => {
      await query("update public.pcs set program_version = $2 where id = $1", [a.pcs.stores, program]);
      const [row] = await query<{ told: { noticeVersion: number } }>(
        "select app.pc_settings(p) as told from public.pcs p where p.id = $1",
        [a.pcs.stores],
      );
      return row!.told.noticeVersion;
    };
    expect([await version("0.1.11"), await version("0.1.12"), await version("0.2.0"), await version("odd")]).toEqual([
      1, 2, 2, 1,
    ]);
  });
});

it("a program that has just updated itself hears of the new notice at its first check-in", async () => {
  await withPcs(async (query) => {
    const told = async (program: string) => {
      const [row] = await as(query, null, () =>
        query<{ reply: { settings: { noticeVersion: number } } }>(
          "select public.device_check_in(device_key => $1, settings_version => null, program_version => $2, pc_clock => now()) as reply",
          [keyOf(orgA, "stores"), program],
        ),
      );
      return row!.reply.settings.noticeVersion;
    };
    expect([await told("0.1.11"), await told("0.1.12"), await told("0.1.12")]).toEqual([1, 2, 2]);
  });
});

it("a customer that leaves takes its device IDs along", async () => {
  await withTwoCustomers(pool)(async (query, a, b) => {
    const c = await createCustomer(query, "Customer C", "5550001112");
    await tellOf(query, "stores", "box 2", {}, "5550001112");
    expect(await query("select from app.machines where entity_id = $1", [c.id])).toHaveLength(1);
    expect(a.id).not.toBe(b.id);
    await query("update public.entities set status = 'cancelled' where id = $1", [c.id]);
    await query("update public.entities set cancelled_at = now() - interval '91 days' where id = $1", [c.id]);
    await query("select app.delete_customer_data($1)", [c.id]);
    expect(await query("select from app.machines where entity_id = $1", [c.id])).toEqual([]);
  });
});
