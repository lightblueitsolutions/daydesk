import { randomUUID } from "node:crypto";
import { expect, test } from "./test";
import { appPages } from "@/modules/sign-in/addresses";
import { fullCompany, letIn } from "./company";
import { signIn, sql } from "./people";

// 06-build-plan.md, M30, test 1, for addresses: everyone at one company opens the pages, files and lists of another.
// tests/db/attack.test.ts does the same with the functions behind them.
const mark = "Zxqv";

test("no address gives anything of another company, whoever asks", async ({ browser }) => {
  test.setTimeout(180_000);
  const [own, other] = [await fullCompany("Mine"), await fullCompany(mark)];
  const one = async (table: string, where = "true") =>
    (
      await sql<Record<string, string>>(
        `select * from public.${table} t where t.entity_id = $1 and ${where} order by t.id limit 1`,
        [other.id],
      )
    )[0]!;
  const [person, project, task, device, rule, view] = [
    await one("users", `t.id = '${other.people.employee.id}'`),
    await one("projects"),
    await one("tasks"),
    await one("devices"),
    await one("rules"),
    await one("saved_views"),
  ];
  const [job] = await sql<{ id: string }>(
    `insert into public.export_jobs (id, entity_id, asked_by, report, format, filters, state, file_path, bytes, ready_at, ends_at)
     values (gen_random_uuid(), $1, $2, 'worked', 'xlsx', '{}', 'ready', 'made-up/file.xlsx', 1000, now(), now() + interval '1 day') returning id`,
    [other.id, other.people.owner.id],
  );
  // Numbers and codes start from 1 at every company, so the same address can be one of their own. The mark tells them apart.
  const records = [
    `/device-${device.number}`,
    `/loc-${other.locations.head}`,
    `/area-${other.areas.stores}`,
    `/person-${person.user_number}`,
    `/project-${project.code}`,
    `/task-${task.code}`,
    `/rule-${rule.number}`,
  ];
  const files = [
    `/rep-file-${job!.id}`,
    `/save-export/${job!.id}/1`,
    `/report/person/download?format=xlsx&person=${person.user_number}`,
    `/report/attendance/download?format=xlsx&person=${person.user_number}`,
  ];
  const asked = new URLSearchParams({
    who: person.user_number!,
    person: person.user_number!,
    place: other.locations.head,
    location: other.locations.head,
    area: other.areas.stores,
    team: other.teams.desk,
    project: project.code!,
    task: task.code!,
    client: other.client,
    device: device.number!,
    view: view.id!,
    alert: randomUUID(),
    // In small letters it finds the same, and what the page repeats of it isn't taken for the mark.
    q: mark.toLowerCase(),
    find: mark.toLowerCase(),
  });
  const lists = [
    ...appPages.map((address) => `${address}?${asked}`),
    `/api/board?place=${other.locations.head}`,
    "/api/bell",
    "/api/timer",
  ];

  const opened: Record<string, number> = {};
  const sawOwn: Record<string, boolean> = {};
  const tryAll = async (role: string, id: { id: string }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await signIn(page, await letIn(id));
    await page.waitForURL(({ pathname }) => pathname !== "/sign-in");
    const left = [...records, ...files, ...lists];
    await Promise.all(
      Array.from({ length: 3 }, async () => {
        for (let address = left.pop(); address; address = left.pop()) {
          const answer = await page.request.get(address, { maxRedirects: 5 });
          const words = (await answer.text()).replaceAll(address, "");
          const where = `${role}: ${address}`;
          expect.soft(answer.status(), where).toBeLessThan(500);
          expect.soft(answer.url(), where).not.toContain("made-up/file.xlsx");
          // Nothing may hold a word of the other company.
          expect.soft(words.match(new RegExp(`${mark} [^"<]{0,40}`))?.[0], where).toBeUndefined();
          if (/^\/(loc|area|person)-/.test(address)) expect.soft(words, where).toContain("Page not found");
          if (answer.headers()["content-type"]?.includes("sheet")) expect.soft(where).toBe("no file");
          opened[role] = (opened[role] ?? 0) + 1;
          sawOwn[role] ||= /Mine \w/.test(words);
        }
      }),
    );
    await context.close();
  };
  const roles = Object.entries(own.people);
  for (let at = 0; at < roles.length; at += 3)
    await Promise.all(roles.slice(at, at + 3).map(([role, id]) => tryAll(role, id)));
  expect(Object.values(opened)).toEqual(roles.map(() => records.length + files.length + lists.length));
  // Each of them was really in: they saw something of their own company.
  expect(sawOwn).toEqual(Object.fromEntries(roles.map(([role]) => [role, true])));

  // The other company's own Super Admin does see them, so the test would notice.
  const page = await (await browser.newContext()).newPage();
  await signIn(page, await letIn(other.people.owner));
  await page.waitForURL("/mon-home");
  for (const address of [...records, "/set-users", "/mon-all-devices"])
    expect.soft(await (await page.request.get(address)).text(), address).toContain(`${mark} `);
  const file = await page.request.get(`/rep-file-${job!.id}`);
  expect(file.url()).toContain("made-up/file.xlsx");
  const board = await page.request.get(`/api/board?place=${other.locations.head}`);
  expect(await board.text()).toContain(`${mark} `);
});
