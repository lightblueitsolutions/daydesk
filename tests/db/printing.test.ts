import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { as, call, createPool, refusal, type Query, type Row } from "./client";
import { account, allow, at, forSeveral, inScope, minutes, orgA, upload, withDevicesOn } from "./device-data";
import { asked, refused, withTwoCustomers } from "./people-ask";
import { keyOf, printOf, type Customer, type Person } from "./two-customers";

const pool = createPool();
afterAll(() => pool.end());
const withDevices = (work: (query: Query, a: Customer) => Promise<void>) => withDevicesOn(pool, work);

const printed = (change: Row = {}) => ({
  id: randomUUID(),
  account: printOf("someone"),
  at: at("10:05:20").toISOString(),
  document: "PI-2231.pdf",
  printer: "HP LaserJet 1020",
  pages: 3,
  copies: 2,
  colour: false,
  app: "Tally Prime",
  pageImages: true,
  ...change,
});
const inStores = (change: Row = {}) => printed({ account: printOf("counter"), ...change });
const send = (query: Query, device: string, ...prints: unknown[]) => upload(query, device, { logs: { prints } });

type Listed = Row & { id: string; document: string | null; images: string | null; person: string | null };
type Page = { found: number; more: boolean; rows: Listed[] };
/** The list, without the job that every made-up customer has from nine days ago. */
const list = async (query: Query, by: Person, page = 1) => {
  const seen = await asked<Page>(query, by, "public.prints_page($1)", [page]);
  return { ...seen, rows: seen.rows.filter(({ document }) => document !== "Test page") };
};
const documents = async (query: Query, by: Person) => (await list(query, by)).rows.map(({ document }) => document);
const pagesOf = (query: Query, by: Person, job: string) =>
  asked<{ page: number; path: string }[]>(query, by, "public.print_pages_of($1)", [job]);

const link = (
  query: Query,
  device: string,
  print: string,
  page: unknown,
  id: string = randomUUID(),
  bytes: unknown = 9000,
) =>
  as(query, null, () =>
    call<{ done: boolean; path?: string }>(query, "public.device_page_link($1, $2, $3, $4, $5)", [
      keyOf(orgA, device),
      id,
      print,
      page,
      bytes,
    ]),
  );
const linkRefused = (
  query: Query,
  device: string,
  print: string,
  page: unknown,
  id: string = randomUUID(),
  bytes = 9000,
) =>
  as(query, null, () =>
    refusal(query, "select public.device_page_link($1, $2, $3, $4, $5)", [keyOf(orgA, device), id, print, page, bytes]),
  );
const done = (query: Query, device: string, id: string) =>
  as(query, null, () => call<{ saved: boolean }>(query, "public.device_media_done($1, $2)", [keyOf(orgA, device), id]));
/** The image of a page, sent and saved. */
const sendPage = async (query: Query, device: string, print: string, page: number) => {
  const id = randomUUID();
  const { path } = await link(query, device, print, page, id);
  expect(await done(query, device, id)).toEqual({ saved: true });
  return path!;
};

describe("a print job", () => {
  it("keeps who, when, the document, the printer, pages, copies, colour and the app", async () => {
    await withDevices(async (query, a) => {
      expect(await send(query, "employee", printed())).toEqual({ refused: [], refused_minutes: [] });
      expect((await list(query, a.people.admin)).rows).toEqual([
        {
          id: expect.any(String),
          at: expect.any(String),
          time_zone: "Asia/Kolkata",
          device: "DEV-001",
          use: "personal",
          person: "employee Test",
          document: "PI-2231.pdf",
          printer: "HP LaserJet 1020",
          pages: 3,
          copies: 2,
          colour: false,
          app: "Tally Prime",
          images: null,
        },
      ]);
    });
  });

  it("is saved once, however often it is sent", async () => {
    await withDevices(async (query, a) => {
      const job = printed();
      await send(query, "employee", job, job);
      expect(await send(query, "employee", { ...job, document: "Another" })).toEqual({
        refused: [],
        refused_minutes: [],
      });
      expect(await documents(query, a.people.admin)).toEqual(["PI-2231.pdf"]);
    });
  });

  it("may be without a document or an app, and long names are cut", async () => {
    await withDevices(async (query, a) => {
      await send(
        query,
        "employee",
        printed({ document: "  ", app: null, at: at("10:01").toISOString() }),
        printed({ document: "x".repeat(400), app: "y".repeat(400) }),
      );
      const [long, bare] = (await list(query, a.people.admin)).rows;
      expect([bare!.document, bare!.app]).toEqual([null, null]);
      expect([long!.document!.length, String(long!.app).length]).toEqual([300, 120]);
    });
  });

  it("is refused alone when something in it is wrong, and the others are saved", async () => {
    await withDevices(async (query, a) => {
      const wrong = [
        { pages: 0 },
        { pages: "many" },
        { pages: 2.5 },
        { copies: -1 },
        { printer: "" },
        { printer: null },
        { at: "at noon" },
        { at: new Date(Date.now() + 60_000).toISOString() },
        { at: at("10:00", "2026-01-05").toISOString() },
      ].map((change) => printed(change));
      const reply = await send(query, "employee", ...wrong, printed({ document: "The good one" }));
      expect([...reply.refused].sort()).toEqual(wrong.map(({ id }) => id).sort());
      expect(await documents(query, a.people.admin)).toEqual(["The good one"]);
    });
  });

  it("needs a list of at most 500, each with an id", async () => {
    await withDevices(async (query) => {
      const refusedLogs = (prints: unknown) =>
        as(query, null, () =>
          refusal(query, "select public.device_upload_batch($1, $2, '[]', logs => $3)", [
            keyOf(orgA, "employee"),
            randomUUID(),
            JSON.stringify({ prints }),
          ]),
        );
      expect(await refusedLogs("no list")).toContain("invalid");
      expect(await refusedLogs([{ ...printed(), id: "7" }])).toContain("invalid");
      expect(await refusedLogs(Array.from({ length: 501 }, () => printed()))).toContain("invalid");
      expect(await upload(query, "employee", { logs: { prints: null, later: [1] } })).toMatchObject({ refused: [] });
    });
  });

  it("can't fill the database: a device has at most 2,000 in an hour", async () => {
    await withDevices(async (query, a) => {
      await query(
        `insert into public.print_jobs (entity_id, device_id, person_id, location_id, area_id, sent_id, printed_at, printer, pages,
           copies, is_colour, has_images)
         select $1, $2, $3, $4, $5, gen_random_uuid(), now() - interval '1 hour', 'P', 1, 1, false, false from generate_series(1, 2000)`,
        [a.id, a.devices.employee, a.people.employee.id, a.locations.head, a.areas.stores],
      );
      await as(query, null, async () => {
        const text = await refusal(query, "select public.device_upload_batch($1, $2, '[]', logs => $3)", [
          keyOf(orgA, "employee"),
          randomUUID(),
          JSON.stringify({ prints: [printed()] }),
        ]);
        expect(text).toContain("limit_reached");
      });
    });
  });
});

describe("whose a print job is", () => {
  it("on a shared device only the device is named", async () => {
    await withDevices(async (query, a) => {
      await send(query, "stores", inStores());
      const [job] = (await list(query, a.people.admin)).rows;
      expect(job).toMatchObject({ device: "DEV-002", use: "shared", person: null });
    });
  });

  it("on a multi-user device it is of the person the Windows account belongs to", async () => {
    await withDevices(async (query, a) => {
      await forSeveral(query, a);
      await account(query, a, a.devices.stores, "lead", a.people.lead);
      await send(query, "stores", printed({ account: printOf("lead") }), inStores({ document: "Of nobody yet" }));
      const people = (await list(query, a.people.admin)).rows.map(({ document, person }) => [document, person]);
      expect(people).toEqual(
        expect.arrayContaining([
          ["PI-2231.pdf", "lead Test"],
          ["Of nobody yet", null],
        ]),
      );
    });
  });

  it("is never kept from an employee's own device", async () => {
    await withDevices(async (query, a) => {
      await query("update public.devices set ownership = 'employee' where id = $1", [a.devices.employee]);
      await query("delete from public.device_assignments where device_id = $1 and ends_at is not null", [
        a.devices.employee,
      ]);
      await query("update public.device_assignments set starts_at = now() - interval '30 days' where device_id = $1", [
        a.devices.employee,
      ]);
      const job = printed();
      expect((await send(query, "employee", job)).refused).toEqual([job.id]);
      expect(await documents(query, a.people.admin)).toEqual([]);
    });
  });
});

describe("printing in Private time", () => {
  it("isn't noted, and what was noted before the minute was known to be private goes, with its page images", async () => {
    await withDevices(async (query, a) => {
      const [early, late, other] = [
        printed({ document: "Early" }),
        printed({ document: "Late", at: at("10:05:59").toISOString() }),
        printed({ document: "Other", at: at("10:06").toISOString() }),
      ];
      await send(query, "employee", early, other);
      const path = await sendPage(query, "employee", early.id, 1);
      const reply = await upload(query, "employee", { minutes: minutes("10:05", "p"), logs: { prints: [late] } });
      expect(reply.refused).toEqual([late.id]);
      expect(await documents(query, a.people.admin)).toEqual(["Other"]);
      expect(await query("select path from app.old_files where path = $1", [path])).toHaveLength(1);
    });
  });

  it("goes also when the minute itself is refused, because its person isn't monitored any more", async () => {
    await withDevices(async (query, a) => {
      await send(query, "employee", printed());
      await query("update public.users set is_monitored = false where id = $1", [a.people.employee.id]);
      await upload(query, "employee", { minutes: minutes("10:05", "p") });
      expect(
        await query("select from public.print_jobs where device_id = $1 and document = 'PI-2231.pdf'", [
          a.devices.employee,
        ]),
      ).toEqual([]);
    });
  });

  it("a page on its way then is not saved", async () => {
    await withDevices(async (query) => {
      const [job, id] = [printed(), randomUUID()];
      await send(query, "employee", job);
      await link(query, "employee", job.id, 1, id);
      await upload(query, "employee", { minutes: minutes("10:05", "p") });
      expect(
        await as(query, null, () =>
          refusal(query, "select public.device_media_done($1, $2)", [keyOf(orgA, "employee"), id]),
        ),
      ).toContain("invalid");
    });
  });
});

describe("page images", () => {
  const opened = (work: (query: Query, a: Customer) => Promise<void>) =>
    withDevices(async (query, a) => {
      await allow(query, a.people.admin, "screen_text.view");
      await work(query, a);
    });

  it("are sent one by one and opened in the order of the pages", async () => {
    await opened(async (query, a) => {
      const job = printed();
      await send(query, "employee", job);
      const imagesOf = async () => (await list(query, a.people.admin)).rows[0]!;
      expect((await imagesOf()).images).toBe("coming");
      const second = await sendPage(query, "employee", job.id, 2);
      const first = await sendPage(query, "employee", job.id, 1);
      const row = await imagesOf();
      expect(row.images).toBe("here");
      expect(await pagesOf(query, a.people.admin, row.id)).toEqual([
        { page: 1, path: first },
        { page: 2, path: second },
      ]);
    });
  });

  it("a page that is there already isn't asked for again, and of two at once one stays", async () => {
    await opened(async (query, a) => {
      const [job, one, two] = [printed(), randomUUID(), randomUUID()];
      await send(query, "employee", job);
      const first = await link(query, "employee", job.id, 1, one);
      const again = await link(query, "employee", job.id, 1, two);
      expect(await link(query, "employee", job.id, 1, one)).toEqual(first);
      await done(query, "employee", one);
      expect(await done(query, "employee", two)).toEqual({ saved: true });
      expect(await done(query, "employee", one)).toEqual({ saved: true });
      expect(await link(query, "employee", job.id, 1)).toEqual({ done: true });
      const [row] = (await list(query, a.people.admin)).rows;
      expect(await pagesOf(query, a.people.admin, row!.id)).toEqual([{ page: 1, path: first.path }]);
      expect(await query("select path from app.old_files where path = $1", [again.path])).toHaveLength(1);
    });
  });

  it("are refused for a page or a job that isn't there, a file that is too large and another device's job", async () => {
    await opened(async (query) => {
      const [job, bare] = [printed(), printed({ pageImages: false })];
      await send(query, "employee", job, bare);
      for (const page of [0, 4, null]) expect(await linkRefused(query, "employee", job.id, page)).toContain("invalid");
      expect(await linkRefused(query, "employee", bare.id, 1)).toContain("invalid");
      expect(await linkRefused(query, "employee", randomUUID(), 1)).toContain("invalid");
      expect(await linkRefused(query, "stores", job.id, 1)).toContain("invalid");
      expect(await linkRefused(query, "employee", job.id, 1, randomUUID(), 5_000_001)).toContain("invalid");
      expect(await linkRefused(query, "employee", job.id, 1, randomUUID(), 0)).toContain("invalid");
    });
  });

  it("says when the printer's driver gives none", async () => {
    await opened(async (query, a) => {
      await send(query, "employee", printed({ pageImages: false }));
      expect((await list(query, a.people.admin)).rows[0]!.images).toBe("not_available");
    });
  });

  it("are gone after a year, while the job stays for three", async () => {
    await opened(async (query, a) => {
      const job = printed();
      await send(query, "employee", job);
      await sendPage(query, "employee", job.id, 1);
      const age = (time: string) =>
        query("update public.print_jobs set printed_at = now() - $2::interval where sent_id = $1", [job.id, time]);
      await age("366 days");
      const [row] = (await list(query, a.people.admin)).rows;
      expect(row!.images).toBe("deleted");
      expect(await pagesOf(query, a.people.admin, row!.id)).toEqual([]);
      await age("1097 days");
      expect((await list(query, a.people.admin)).rows).toEqual([]);
    });
  });
});

describe("who sees print jobs", () => {
  it("managers see those of the people below them and of shared devices in their scope, and an employee sees none", async () => {
    await withDevices(async (query, a) => {
      await send(query, "employee", printed({ document: "Theirs" }));
      await send(query, "stores", inStores({ document: "At the counter" }));
      expect((await documents(query, a.people.admin)).sort()).toEqual(["At the counter", "Theirs"]);
      expect(await documents(query, a.people.lead)).toEqual(["Theirs"]);
      await inScope(query, a, a.people.lead, a.areas.stores);
      expect((await documents(query, a.people.lead)).sort()).toEqual(["At the counter", "Theirs"]);
      expect(await refused(query, a.people.employee, "public.prints_page()")).toContain("forbidden");
    });
  });

  it("page images need the right to screen text, in the list, in the pop-up and in the table", async () => {
    await withDevices(async (query, a) => {
      const job = printed();
      await send(query, "employee", job);
      await sendPage(query, "employee", job.id, 1);
      const [row] = (await list(query, a.people.lead)).rows;
      expect(row!.images).toBeNull();
      expect(await refused(query, a.people.lead, `public.print_pages_of('${row!.id}')`)).toContain("forbidden");
      const paths = (by: Person) =>
        as(query, by.signIn, () =>
          query("select file_path from public.print_pages where print_job_id = $1", [row!.id]),
        );
      expect(await paths(a.people.lead)).toEqual([]);
      const read = (column: string) =>
        as(query, a.people.lead.signIn, () => refusal(query, `select ${column} from public.print_jobs`));
      expect(await read("has_images")).toContain("permission denied");
      await allow(query, a.people.lead, "screen_text.view");
      expect(await paths(a.people.lead)).toHaveLength(1);
      expect(await pagesOf(query, a.people.lead, row!.id)).toHaveLength(1);
      // The right alone doesn't open what is outside someone's scope.
      await query("delete from public.team_members where entity_id = $1", [a.id]);
      expect(await pagesOf(query, a.people.lead, row!.id)).toEqual([]);
      expect(await paths(a.people.lead)).toEqual([]);
    });
  });

  it("another customer sees neither the jobs nor the pages", async () => {
    await withTwoCustomers(pool)(async (query, a, b) => {
      const jobs = async (by: Person) => (await asked<Page>(query, by, "public.prints_page()")).rows;
      const [ofA] = await jobs(a.people.owner);
      expect((await jobs(b.people.owner)).map(({ id }) => id)).not.toContain(ofA!.id);
      expect(await pagesOf(query, b.people.owner, ofA!.id)).toEqual([]);
      expect(await pagesOf(query, a.people.owner, ofA!.id)).toHaveLength(1);
    });
  });
});

it("the list comes 50 at a time, the newest first, up to 1,000, and stays fast", async () => {
  await withDevices(async (query, a) => {
    await query("set local session_replication_role = replica");
    await query(
      `insert into public.print_jobs (entity_id, device_id, person_id, location_id, area_id, sent_id, printed_at, document, printer,
         pages, copies, is_colour, has_images)
       select $1, $2, $3, $4, $5, gen_random_uuid(), now() - n * interval '1 minute', 'Number ' || n, 'P', 1, 1, false, false
       from generate_series(1, 50000) n`,
      [a.id, a.devices.employee, a.people.employee.id, a.locations.head, a.areas.stores],
    );
    await query("set local session_replication_role = origin");
    const from = performance.now();
    const first = await list(query, a.people.admin);
    expect(performance.now() - from).toBeLessThan(500);
    expect([first.found, first.more, first.rows.length, first.rows[0]!.document]).toEqual([1000, true, 50, "Number 1"]);
    expect((await list(query, a.people.admin, 20)).rows.at(-1)!.document).toBe("Number 1000");
    expect((await list(query, a.people.admin, 21)).rows).toEqual([]);
  });
});
