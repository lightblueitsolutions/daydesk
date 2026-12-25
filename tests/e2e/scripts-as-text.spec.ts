import { globSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "./test";
import { appPages, recordPages } from "@/modules/sign-in/addresses";
import { fullCompany, letIn } from "./company";
import { signIn, sql } from "./people";
import { consoleSite, newProductAdmin, signedIn } from "./product-admin";

// 06-build-plan.md, M30, test 2: a name, comment, file name or screen text that holds a script shows as plain text.
// Here every word that a company typed or a device sent holds one, and every page is opened.

/** A picture that can't load runs its script, wherever a page takes these words for a part of itself. */
const script = `<img src=x onerror=hacked()>`;

/** A company with something of everything, whose every word holds the script. */
async function companyOfScripts() {
  const company = await fullCompany(script, async (query, { id, people, locations }) => {
    await query("update public.templates set boards = $2 where entity_id = $1 and boards::text like '%name%'", [
      id,
      JSON.stringify([{ name: `${script} board`, tasks: [{ title: `${script} task` }] }]),
    ]);
    await query("update public.screenshots set screen_text = $2 where entity_id = $1", [id, `${script} img`]);
    // The audit trail can't be changed afterwards.
    await query(
      `select app.write_audit($1, $2, 'Location changed', 'location', $3, jsonb_build_object('name', $4::text),
         jsonb_build_object('name', $4::text || ' 2'), $4, 'screen', null, $4)`,
      [id, people.owner.id, locations.head, script],
    );
  });
  return { ...company, username: await letIn(company.people.owner) };
}

const reportNames = [
  ...readFileSync("src/modules/reports/reports.ts", "utf8")
    .match(/reportNames = \[([^\]]*)\]/)![1]!
    .matchAll(/"([a-z]+)"/g),
].map(([, name]) => name!);

/** Notes when the script runs. */
const listen = (page: Page) =>
  page.addInitScript(() => {
    const seen = window as unknown as { ran: number; hacked: () => void };
    seen.ran = 0;
    seen.hacked = () => seen.ran++;
  });
const harm = (page: Page) =>
  page.evaluate(() => ({
    ran: (window as unknown as { ran: number }).ran,
    parts: document.querySelectorAll('[onerror], [src="x"]').length,
  }));
const shown = (page: Page, where = "main") => page.locator(where).innerText();

test("a script in any word of a company shows as plain text on every page", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const company = await companyOfScripts();
  const one = async (words: string) => (await sql<{ value: string }>(words, [company.id]))[0]!.value;
  const records: Record<Exclude<keyof typeof recordPages, "/rep-file-" | "/report-">, string> = {
    "/device-": await one("select number as value from public.devices where entity_id = $1 order by number limit 1"),
    "/loc-": company.locations.head,
    "/area-": company.areas.stores,
    "/person-": await one(
      `select user_number as value from public.users where id = '${company.people.employee.id}' and entity_id = $1`,
    ),
    "/project-": await one(
      `select code as value from public.projects where id = '${company.projects.desk}' and entity_id = $1`,
    ),
    "/task-": await one(`select code as value from public.tasks where id = '${company.task}' and entity_id = $1`),
    "/tpl-": "alert.raised",
    "/rule-": await one("select number as value from public.rules where entity_id = $1 limit 1"),
    "/profile-": await one("select id::text as value from public.productivity_profiles where entity_id = $1 limit 1"),
  };
  // The day of what its device sent.
  const day = await one("select max(day)::text as value from public.daily_summaries where entity_id = $1");
  const addresses = [
    ...appPages,
    ...Object.entries(records).map(([start, record]) => start + record),
    ...reportNames.map((name) => `/report-${name}`),
  ].map((address) => `${address}?${new URLSearchParams({ day, from: day, to: day, period: "custom", q: "img" })}`);

  await listen(page);
  await signIn(page, company.username);
  await page.waitForURL("/mon-home");
  const signedInAs = await page.context().storageState();
  const plain: string[] = [];
  const open = async (window: Page) => {
    for (let address = addresses.pop(); address; address = addresses.pop()) {
      await window.goto(address);
      await expect(window.locator("main h1").filter({ visible: true }).first(), address).toBeVisible();
      await window.waitForLoadState("networkidle");
      expect.soft(await harm(window), address).toEqual({ ran: 0, parts: 0 });
      if ((await shown(window)).includes(script)) plain.push(address.split("?")[0]!);
    }
  };
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      const window = await (await browser.newContext({ storageState: signedInAs })).newPage();
      await listen(window);
      await open(window);
    }),
  );
  // The words were really there: otherwise the test would say nothing.
  for (const address of [
    "/mon-home",
    "/mon-all-devices",
    "/mon-people",
    "/mon-alerts",
    "/mon-ocr",
    "/mon-print",
    "/set-users",
    "/set-locations",
    "/set-audit",
    "/work-projects",
    "/work-clients",
    `/task-${records["/task-"]}`,
    `/project-${records["/project-"]}`,
    `/device-${records["/device-"]}`,
  ])
    expect.soft(plain, address).toContain(address);
});

test("the console shows a customer's words as plain text too", async ({ page, context }) => {
  const company = await companyOfScripts();
  await signedIn(context, await newProductAdmin(`${script} Admin`));
  await listen(page);
  for (const address of ["/", `/customers/${company.id}`]) {
    await page.goto(`${consoleSite}${address}`);
    expect(await harm(page), address).toEqual({ ran: 0, parts: 0 });
    expect(await shown(page, "body"), address).toContain(script);
  }
});

test("the script does run where a page is careless, so these tests would see it", async ({ page }) => {
  await listen(page);
  await page.goto("/sign-in");
  await page.evaluate((words) => document.body.insertAdjacentHTML("beforeend", words), script);
  await expect.poll(() => harm(page)).toEqual({ ran: 1, parts: 1 });
});

test("only fixed text is ever written into a page as it is", () => {
  const files = globSync("src/**/*.{ts,tsx}").filter((file) =>
    /dangerouslySetInnerHTML|innerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|srcDoc/.test(
      readFileSync(file, "utf8"),
    ),
  );
  // The shapes of the icons, and the script that sets light or dark before the page shows.
  expect(files.sort()).toEqual(["src/frame/first-theme.tsx", "src/ui/icon.tsx"]);
});
