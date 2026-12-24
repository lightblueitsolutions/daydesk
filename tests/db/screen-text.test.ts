import { randomInt, randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { as, call, createPool, refusal, trial, type Query } from "./client";
import { allow, at, inScope, minutes, orgA, piece, upload, withDevicesOn } from "./device-data";
import { asked, refused, withTwoCustomers } from "./people-ask";
import { createCustomer, keyOf, printOf, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());
/** The Admin of the made-up customer may search. */
const withDevices = (work: (query: Query, a: Customer) => Promise<void>) =>
  withDevicesOn(pool, async (query, a) => {
    await allow(query, a.people.admin, "screen_text.view");
    await work(query, a);
  });

type Shot = { text?: string | null; at?: Date; blurred?: boolean; screen?: number };
/** A picture that is taken, read, sent and saved. Without `text` the device couldn't read it. */
const take = async (query: Query, device: "employee" | "stores", { text, screen = 1, ...shot }: Shot = {}) => {
  const id = randomUUID();
  await as(query, null, () =>
    call(query, "public.device_upload_link($1, $2, 'screenshot', $3, $4, $5, 1000, 100, $6, 'schedule')", [
      keyOf(orgA, device),
      id,
      shot.at ?? at("10:05:20"),
      printOf(device === "stores" ? "counter" : "someone"),
      screen,
      shot.blurred ?? false,
    ]),
  );
  await as(query, null, () =>
    call(query, "public.device_media_done($1, $2, $3)", [keyOf(orgA, device), id, text ?? null]),
  );
  const [saved] = await query<{ id: string }>("select id from app.uploads where media_id = $1", [id]);
  return saved!.id;
};
type Hit = {
  kind: string;
  id: string;
  at: string;
  time_zone: string;
  device: string;
  person: string | null;
  text: string;
  cut: boolean;
  number: string | null;
};
type Found = { found: number; more: boolean; back_to: string | null; hits: Hit[] };
const search = (query: Query, by: Person, words: string, page = 1) =>
  asked<Found>(query, by, "public.screen_text_search($1, $2)", [words, page]);
const idsOf = ({ hits }: Found) => hits.map(({ id }) => id);
const textOf = (query: Query, by: Person, id: string, kind = "screenshot") =>
  asked<{ text: string | null; app?: string | null } | null>(query, by, "public.screen_text_of($1, $2)", [kind, id]);

const bill = "ICEGATE\nShipping bill SB-77120\nSubmission failed, retry";

describe("searching screen text", () => {
  it("finds the screenshots on which the words stand, the newest first, with what stands around them", async () => {
    await withDevices(async (query, a) => {
      await upload(query, "employee", { apps: [piece("10:00", "10:30", "Google Chrome", { title: "Bills" })] });
      const first = await take(query, "employee", { text: bill });
      await take(query, "employee", { text: "Packing list PL-0912", at: at("10:10") });
      const last = await take(query, "stores", { text: "a SHIPPING\n  BILL, again", at: at("10:20") });
      const seen = await search(query, a.people.admin, "shipping bill");
      expect([seen.found, seen.more, idsOf(seen)]).toEqual([2, false, [last, first]]);
      expect(seen.hits[1]).toMatchObject({
        kind: "screenshot",
        at: expect.any(String),
        time_zone: "Asia/Kolkata",
        device: "DEV-001",
        person: "employee Test",
        text: bill,
        cut: false,
      });
      expect(new Date(seen.hits[1]!.at)).toEqual(at("10:05:20"));
      expect(seen.hits[0]).toMatchObject({ person: null, text: "a SHIPPING\n  BILL, again" });
      expect(await textOf(query, a.people.admin, first)).toMatchObject({ text: bill, app: "Google Chrome · Bills" });
    });
  });

  it("takes numbers, codes, capitals, the beginning of a last word and signs as people type them", async () => {
    await withDevices(async (query, a) => {
      const id = await take(query, "employee", { text: bill });
      const hits = async (words: string) => (await search(query, a.people.admin, words)).found;
      for (const words of ["SB-77120", "sb 771", "77120", "bill: SB", "  Shipping   Bi", "icegate"])
        expect([words, await hits(words)]).toEqual([words, 1]);
      // Not in this order, not next to each other, or the end of a word.
      for (const words of ["bill shipping", "shipping SB", "hipping", "7712 submission", "nothing"])
        expect([words, await hits(words)]).toEqual([words, 0]);
      for (const words of ["", "   ", "' | !", "\\", "%", "&:*"])
        expect(await search(query, a.people.admin, words)).toEqual({ found: 0, more: false, back_to: null, hits: [] });
      expect(id).toBeTruthy();
    });
  });

  it("finds an amount in a long ledger, a long word by its beginning, and Hindi words apart from each other", async () => {
    await withDevices(async (query, a) => {
      const ledger = Array.from({ length: 400 }, (_, n) => `total ${n + 10},000.00`).join("\n");
      await take(query, "employee", { text: `${ledger}\nTotal amount 91,250.00` });
      await take(query, "employee", { text: `${"z".repeat(5000)} काल`, screen: 2 });
      const hits = async (words: string) => (await search(query, a.people.admin, words)).found;
      for (const words of ["91,250.00", "total amount", "z".repeat(150), "काल"])
        expect([words, await hits(words)]).toEqual([words, 1]);
      expect(await hits("कुल")).toBe(0);
    });
  });

  it("shows the words around a place far down in a long text", async () => {
    await withDevices(async (query, a) => {
      await take(query, "employee", { text: `${"top line ".repeat(300)}needle ${"bottom line ".repeat(300)}` });
      const [hit] = (await search(query, a.people.admin, "needle")).hits;
      expect(hit!.cut).toBe(true);
      expect(hit!.text).toHaveLength(200);
      expect(hit!.text.indexOf("needle")).toBe(60);
    });
  });

  it("finds a clip too, with its number", async () => {
    await withDevices(async (query, a) => {
      // As the device says it, for a clip that waits for its file.
      const [clip] = await query<{ id: string }>(
        `update public.recordings set state = 'asked', file_path = null, started_at = null, seconds = null, bytes = null
         where entity_id = $1 returning id`,
        [a.id],
      );
      await query(
        `insert into app.uploads (device_id, media_id, kind, file_path, row)
         values ($1, $2, 'recording', 'clip', jsonb_build_object('started_at', $3::timestamptz, 'seconds', 118, 'screen_no', 1, 'bytes', 1000))`,
        [a.devices.employee, clip!.id, at("10:00")],
      );
      await as(query, null, () =>
        call(query, "public.device_media_done($1, $2, 'Upload to ICEGATE failed')", [
          keyOf(orgA, "employee"),
          clip!.id,
        ]),
      );
      expect((await search(query, a.people.admin, "upload icegate")).found).toBe(0);
      const [hit] = (await search(query, a.people.admin, "to icegate")).hits;
      expect(hit).toMatchObject({ kind: "recording", number: "REC-901", person: "employee Test" });
      expect(await textOf(query, a.people.admin, hit!.id, "recording")).toEqual({ text: "Upload to ICEGATE failed" });
    });
  });

  it("comes 50 at a time and stops at the newest 500", async () => {
    await withDevices(async (query, a) => {
      await query(
        `insert into public.screenshots (entity_id, device_id, person_id, location_id, area_id, taken_at, screen_no, file_path,
           thumb_path, bytes, reason, screen_text)
         select $1, $2, $3, $4, $5, $6::timestamptz - n * interval '20 minutes', 1, 'a', 'b', 1000, 'schedule', 'the usual screen ' || n
         from generate_series(1, 510) n`,
        [a.id, a.devices.employee, a.people.employee.id, a.locations.head, a.areas.stores, at("09:00")],
      );
      const first = await search(query, a.people.admin, "usual");
      expect([first.found, first.more, first.hits.length]).toEqual([500, true, 50]);
      expect(first.hits[0]!.text).toBe("the usual screen 1");
      expect((await search(query, a.people.admin, "usual", 10)).hits.at(-1)!.text).toBe("the usual screen 500");
      expect((await search(query, a.people.admin, "usual", 11)).hits).toEqual([]);
    });
  });
});

describe("a screenshot without text", () => {
  it("says nothing when the device couldn't read it, and is empty when there was no text on it", async () => {
    await withDevices(async (query, a) => {
      const [unread, bare] = [await take(query, "employee"), await take(query, "employee", { text: "", screen: 2 })];
      expect((await textOf(query, a.people.admin, unread))!.text).toBeNull();
      expect((await textOf(query, a.people.admin, bare))!.text).toBe("");
    });
  });

  it("has none when it is blurred, on the device or later", async () => {
    await withDevices(async (query, a) => {
      const onDevice = await take(query, "employee", { text: "secret one", blurred: true });
      const later = await take(query, "employee", { text: "secret two", screen: 2 });
      expect((await textOf(query, a.people.admin, onDevice))!.text).toBeNull();
      expect((await search(query, a.people.admin, "secret")).found).toBe(1);
      await query("update public.screenshots set is_blurred = true, blur_reason = 'A password' where id = $1", [later]);
      expect((await textOf(query, a.people.admin, later))!.text).toBeNull();
      expect((await search(query, a.people.admin, "secret")).found).toBe(0);
    });
  });

  it("goes with its picture when the minute turns out to be Private time", async () => {
    await withDevices(async (query, a) => {
      const id = await take(query, "employee", { text: "my own letter" });
      await upload(query, "employee", { minutes: minutes("10:05", "p") });
      expect(await textOf(query, a.people.admin, id)).toBeNull();
      expect((await search(query, a.people.admin, "letter")).found).toBe(0);
    });
  });

  it("a clip that fails afterwards loses its text", async () => {
    await withDevices(async (query, a) => {
      await query("update public.recordings set screen_text = 'words' where entity_id = $1", [a.id]);
      await query(
        `update public.recordings set state = 'failed', file_path = null, started_at = null, seconds = null, bytes = null
         where entity_id = $1`,
        [a.id],
      );
      expect(await query("select screen_text from public.recordings where entity_id = $1", [a.id])).toEqual([
        { screen_text: null },
      ]);
    });
  });
});

describe("who may read screen text", () => {
  it("only people with the right to it, and the right to the pictures doesn't open it", async () => {
    await withDevices(async (query, a) => {
      const id = await take(query, "employee", { text: bill });
      await allow(query, a.people.lead, "screenshots.view", "recordings.view");
      for (const what of ["public.screen_text_search('bill')", `public.screen_text_of('screenshot', '${id}')`]) {
        expect(await refused(query, a.people.lead, what)).toContain("forbidden");
        expect(await refused(query, a.people.employee, what)).toContain("forbidden");
      }
      const read = (table: string) =>
        as(query, a.people.lead.signIn, () => refusal(query, `select screen_text from public.${table}`));
      expect(await read("screenshots")).toContain("permission denied");
      expect(await read("recordings")).toContain("permission denied");
      expect(
        await as(query, a.people.lead.signIn, () =>
          query("select file_path from public.screenshots where id = $1", [id]),
        ),
      ).toHaveLength(1);
    });
  });

  it("a manager finds only what is of the people below them, and of a shared device in their scope", async () => {
    await withDevices(async (query, a) => {
      await allow(query, a.people.lead, "screen_text.view");
      const [theirs, ofNobody] = [
        await take(query, "employee", { text: bill }),
        await take(query, "stores", { text: bill }),
      ];
      expect(idsOf(await search(query, a.people.lead, "bill"))).toEqual([theirs]);
      expect(await textOf(query, a.people.lead, ofNobody)).toBeNull();
      await query("delete from public.team_members where entity_id = $1", [a.id]);
      expect((await search(query, a.people.lead, "bill")).found).toBe(0);
      await inScope(query, a, a.people.lead, a.areas.stores);
      expect(idsOf(await search(query, a.people.lead, "bill"))).toContain(ofNobody);
    });
  });

  it("another customer finds nothing", async () => {
    await withTwoCustomers(pool)(async (query, a, b) => {
      await query("update public.screenshots set screen_text = 'only here' where entity_id = $1", [a.id]);
      expect((await search(query, a.people.owner, "only here")).found).toBe(1);
      expect((await search(query, b.people.owner, "only here")).found).toBe(0);
      const [{ id }] = (await query<{ id: string }>("select id from public.screenshots where entity_id = $1", [
        a.id,
      ])) as [{ id: string }];
      expect(await textOf(query, b.people.owner, id)).toBeNull();
    });
  });
});

describe("a search among 30,000 screenshots", () => {
  // A customer of its own: other tests would wait for the usual one.
  const withCrowd = (work: (query: Query, a: Customer) => Promise<void>) =>
    trial(pool, async (query) => {
      const a = await createCustomer(query, "Crowd", String(randomInt(1_000_000_000, 2_000_000_000)));
      await query("set local session_replication_role = replica");
      // 3,000 letters each, one every 10 seconds. The parts repeat, so that making them takes no time.
      await query(
        `with parts as materialized (select array_agg(part) as part from (
           select string_agg(md5(k::text), ' ') as part from generate_series(1, 9000) k group by k % 100) p)
         insert into public.screenshots (entity_id, device_id, person_id, location_id, area_id, taken_at, screen_no, file_path,
           thumb_path, bytes, reason, screen_text)
         select $1, $2, case when n % 10000 = 0 then $4::uuid else $3::uuid end, $5, $6, now() - n * interval '10 seconds', 1, 'a',
           'b', 1000, 'schedule', 'File Edit View ' || part[1 + n % 100] || case when n in (25000, 29000) then ' a needle here' else '' end
         from parts, generate_series(1, 30000) n`,
        [a.id, a.devices.employee, a.people.owner.id, a.people.employee.id, a.locations.head, a.areas.stores],
      );
      await query("set local session_replication_role = origin");
      // As the database does by itself within minutes.
      await query("analyze public.screenshots");
      await work(query, a);
    });

  it("is quick for what is found, and gives up in time on what is hard to find, saying how far it looked", async () => {
    await withCrowd(async (query, a) => {
      const { owner, lead } = a.people;
      await allow(query, lead, "screen_text.view");
      for (const [who, words, found, most, all] of [
        [owner, "file edit", 500, 500, true],
        [owner, "needle here", 2, 500, true],
        [owner, "no such thing", 0, 500, true],
        [owner, "edit file", 0, 4000, false],
        [lead, "file", 3, 4000, true],
      ] as const) {
        const from = performance.now();
        const seen = await search(query, who, words);
        const took = Math.round(performance.now() - from);
        expect([words, seen.found, took < most]).toEqual([words, found, true]);
        if (all) expect([words, seen.back_to]).toEqual([words, null]);
        else expect(new Date(seen.back_to!).getTime()).toBeLessThan(Date.now());
      }
    });
  }, 90_000);
});
