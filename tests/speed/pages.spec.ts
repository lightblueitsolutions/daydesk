import { expect, test } from "../e2e/test";
import { link } from "../e2e/ai-app";
import { signIn, sql } from "../e2e/people";
import { largeCompany } from "./fill";

// 06-build-plan.md, M30, test 3: with millions of activity rows, the main pages are there within half a second for 95%
// of the times that they are opened. Measured in a browser, from the request until everything of the page has arrived.
const goal = 500;
const times = 12;
const tell = (words: string) => process.stdout.write(`${words}\n`);

test("the main pages open within half a second with millions of rows", async ({ browser }) => {
  test.setTimeout(900_000);
  const began = Date.now();
  const large = await largeCompany();
  tell(`${large.rows.toLocaleString("en-IN")} rows in ${Math.round((Date.now() - began) / 1000)} s`);
  expect(large.rows).toBeGreaterThan(5_000_000);

  const watching = [
    "/mon-home",
    "/mon-now",
    "/mon-people",
    "/mon-alerts",
    "/mon-all-devices",
    "/mon-insights",
    "/mon-shots",
    `/mon-shots?who=${large.person}`,
    "/mon-ocr?q=invoice",
    "/mon-print",
    "/mon-peripherals",
    "/mon-input",
    `/person-${large.person}`,
    `/device-${large.device}`,
    "/work-home",
    "/work-tasks",
    "/work-timesheets",
    `/project-${large.project}`,
    `/task-${large.task}`,
    "/report-worked",
    "/report-attendance",
    "/report-apps",
    "/rep-scorecard",
  ];
  const pages: Record<string, string[]> = {
    [large.admin]: [
      ...watching,
      "/set-users",
      "/set-audit",
      "/work-projects",
      `/loc-${large.place}`,
      "/me-ai",
      "/set-mcp",
    ],
    [large.manager]: watching,
    [large.employee]: ["/work-my", "/work-timesheets", `/task-${large.task}`],
  };
  const all: number[] = [];
  const slow: string[] = [];
  for (const [username, addresses] of Object.entries(pages)) {
    const page = await (await browser.newContext()).newPage();
    await signIn(page, username);
    await page.waitForURL(({ pathname }) => pathname !== "/sign-in");
    for (const address of addresses) {
      const took: number[] = [];
      for (let time = 0; time <= times; time++) {
        await page.goto(address);
        const ms = await page.evaluate(
          () => (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming).domContentLoadedEventEnd,
        );
        // The first one also starts what the server hasn't used yet.
        if (time) took.push(ms);
      }
      await expect(page.locator("main h1").filter({ visible: true }).first(), address).toBeVisible();
      await expect(page.getByText(/Couldn't load|Page not found/), address).toHaveCount(0);
      took.sort((a, b) => a - b);
      const middle = took[Math.floor(times / 2)]!;
      const line = `${Object.keys(pages).indexOf(username) + 1} ${address.split("?")[0]}: ${Math.round(middle)} ms, at most ${Math.round(took.at(-1)!)} ms`;
      tell(line);
      if (middle > goal) slow.push(line);
      all.push(...took);
    }
    await page.context().close();
  }

  // An assistant (M31) waits for the same functions. Four times each: a person has 60 calls a minute.
  const day = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
  const questions: [string, Record<string, unknown>][] = [
    ["about_me", {}],
    ["my_work", {}],
    ["list_projects", {}],
    ["list_tasks", {}],
    ["read_task", { task: large.task }],
    ["list_timesheets", { day }],
    ["working_now", {}],
    ["people_on_day", { day }],
    ["person_on_day", { person: large.person, day }],
    ["list_alerts", {}],
    ["run_report", { report: "worked", from: day, to: day }],
  ];
  for (const [place, username] of [large.admin, large.manager].entries()) {
    const key = `dda_${String(place).repeat(64)}`;
    await sql(
      `update public.roles set ai_allowed = true
       where base <> 'super_admin' and entity_id = (select entity_id from public.user_logins where username = $1)`,
      [username],
    );
    await sql(
      `with person as (update public.user_logins set ai_on = true where username = $1 returning user_id, entity_id),
         made as (insert into public.ai_connections (entity_id, person_id, app_name, second_step)
           select entity_id, user_id, 'Made-up AI', true from person returning id)
       insert into app.ai_keys (connection_id, key_hash, key_until, renew_hash, renew_until)
         select id, app.fingerprint($2), now() + interval '1 hour', $2, now() + interval '1 hour' from made`,
      [username, key],
    );
    for (const [name, asked] of questions) {
      const took: number[] = [];
      for (let time = 0; time <= 4; time++) {
        const began = performance.now();
        const response = await fetch(link, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${key}`,
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
            "MCP-Protocol-Version": "2025-06-18",
          },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: asked } }),
        });
        const answer = await response.text();
        // An app of 2025 gets its answer as an event.
        const said = JSON.parse(/^data: (.+)$/m.exec(answer)?.[1] ?? answer) as {
          result?: { isError?: boolean; content: { text: string }[] };
        };
        if (time) took.push(performance.now() - began);
        expect(said.result?.isError === true ? said.result.content[0]!.text : said.result?.content.length, name).toBe(
          1,
        );
      }
      took.sort((a, b) => a - b);
      const line = `${place + 1} assistant, ${name}: ${Math.round(took[2]!)} ms, at most ${Math.round(took[3]!)} ms`;
      tell(line);
      if (took[2]! > goal) slow.push(line);
      all.push(...took);
    }
  }
  all.sort((a, b) => a - b);
  const most = all[Math.floor(all.length * 0.95)]!;
  tell(`95% of ${all.length} opened within ${Math.round(most)} ms`);
  expect(slow).toEqual([]);
  expect(most).toBeLessThan(goal);
});
