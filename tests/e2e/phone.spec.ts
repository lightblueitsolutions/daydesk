import { readFileSync } from "node:fs";
import { expect, test, type Page } from "./test";
import { appPages, recordPages } from "@/modules/sign-in/addresses";
import { prototypeNow } from "../pictures/compare";
import { openAsDemoPerson, sql } from "./people";
import { deadButtons, notCards, tooSmall, tooWide, widths } from "./phone";
import { wholeMenu } from "./menu";

// Every page of the product at the three widths (06-build-plan.md M29, 03-screens.md section 11).
const height = 740;
const resize = async (page: Page, width: number) => {
  await page.setViewportSize({ width, height });
  // Two frames, so that the page has its new shape.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
};
const open = async (page: Page, address: string) => {
  await resize(page, 1280);
  await page.goto(address);
  await expect(page.locator("main h1").filter({ visible: true }).first(), address).toBeVisible();
  await page.waitForLoadState("networkidle");
};
async function expectFits(page: Page, address: string) {
  expect.soft(await deadButtons(page), `${address}: buttons without a job`).toEqual([]);
  for (const width of widths) {
    await resize(page, width);
    expect.soft(await tooWide(page), `${address} at ${width} px scrolls sideways`).toEqual([]);
    if (width > 900) continue;
    expect.soft(await tooSmall(page.locator("main")), `${address} at ${width} px: too small to tap`).toEqual([]);
    if (width < 640) expect.soft(await notCards(page), `${address}: tables as cards`).toEqual([]);
  }
}

const linksOn = (page: Page, where = "main") =>
  page.locator(`:is(${where}) a[href^='/']`).evaluateAll((all) => all.map((one) => one.getAttribute("href")!));
/** Those of these links that open nothing for this person. */
async function nowhere(page: Page, links: Iterable<string>) {
  const left = [...new Set(links)].filter((link) => !/\/(download|template)\b/.test(link));
  const lost: string[] = [];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let link = left.pop(); link; link = left.pop()) {
        const answer = await page.request.get(link);
        if (!answer.ok() || (await answer.text()).includes(">Page not found<")) lost.push(link);
      }
    }),
  );
  return lost;
}

/** One of each kind of page that belongs to a record. A new kind doesn't pass the types until it is here. */
const records: Record<Exclude<keyof typeof recordPages, "/rep-file-">, string> = {
  "/device-": "/device-DEV-001",
  "/loc-": "/loc-ID",
  "/area-": "/area-ID",
  "/person-": "/person-40128338",
  "/project-": "/project-P001",
  "/task-": "/task-P001-TSK-003",
  "/report-": "/report-worked",
  "/tpl-": "/tpl-alert.raised",
  "/rule-": "/rule-new",
  "/profile-": "/profile-new",
};
/** A fourth of all pages. */
async function partOf(part: number) {
  // The busiest place: where the made-up devices of the prototype are.
  const [place] = await sql<{ loc: string; area: string }>(
    "select location_id as loc, area_id as area from public.devices where number = 'DEV-001' and entity_id = (select entity_id from public.users where user_number = '40128338')",
  );
  return [...appPages, ...Object.values(records)]
    .filter((_, at) => at % PARTS === part)
    .map((address) => address.replace(/^\/(loc|area)-ID$/, (_, kind: "loc" | "area") => `/${kind}-${place![kind]}`));
}

const PARTS = 4;
// They take minutes, so they share the workers and the machines.
test.describe.configure({ mode: "parallel" });
for (let part = 0; part < PARTS; part++)
  test(`every page works on a computer, a tablet and a phone, ${part + 1} of ${PARTS}`, async ({ page }) => {
    test.setTimeout(240_000);
    await openAsDemoPerson(page, "arjun.m", "/mon-home");
    const links: string[] = [];
    for (const address of await partOf(part)) {
      await open(page, address);
      await expectFits(page, address);
      links.push(...(await linksOn(page, "main, .side")));
    }
    expect(await nowhere(page, links)).toEqual([]);
  });

// What another role finds in its own menu.
for (const [username, role] of [
  ["rahul.v", "a Manager"],
  ["anil.j", "a viewer"],
  ["karthik.i", "an Employee"],
  ["biju.g", "an Employee in Background mode"],
] as const)
  test(`every page of ${role} works in the three sizes, and no link leads nowhere`, async ({ page }) => {
    test.setTimeout(240_000);
    await openAsDemoPerson(page, username, "/home");
    await expect(page.locator("main h1").filter({ visible: true }).first()).toBeVisible();
    const seen = new Set<string>([new URL(page.url()).pathname, "/me-profile"]);
    const links: string[] = [];
    // The menu of each part of the product shows only once one is in it.
    for (const address of seen) {
      await open(page, address);
      await expect(page.locator("main h1", { hasText: "Page not found" }), address).toHaveCount(0);
      await expectFits(page, address);
      for (const link of await wholeMenu(page)) seen.add(link.split("?")[0]!);
      links.push(...(await linksOn(page)));
    }
    expect(seen.size).toBeGreaterThan(4);
    expect(await nowhere(page, links)).toEqual([]);
  });

test("the pages that open without a sign-in work in the three sizes", async ({ page }) => {
  for (const address of [
    "/sign-in",
    "/forgot-password",
    "/invite-expired",
    "/invite/none",
    "/blocked?site=movies.example",
    "/shared/none",
  ]) {
    await open(page, address);
    await expectFits(page, address);
  }
});

// Demo Exports has no pictures, prints or timesheets of its own. The made-up pages have one of everything.
const source = readFileSync("src/app/fixtures/[scene]/page.fixture.tsx", "utf8");
const scenes = [
  ...source
    .slice(source.indexOf("const scenes:"), source.indexOf("export const generateStaticParams"))
    .matchAll(/^ {2}"?([a-z0-9-]+)"?:/gm),
].map(([, scene]) => scene!);
for (let part = 0; part < PARTS; part++)
  test(`every made-up page and pop-up holds on a tablet and a phone, ${part + 1} of ${PARTS}`, async ({ page }) => {
    test.setTimeout(240_000);
    expect(scenes.length).toBeGreaterThan(280);
    await page.clock.setFixedTime(prototypeNow);
    for (const scene of scenes.filter((_, place) => place % PARTS === part)) {
      await resize(page, 360);
      await page.goto(`/fixtures/${scene}`);
      for (const width of [360, 768]) {
        await resize(page, width);
        const where = `${scene} at ${width} px`;
        expect.soft(await tooWide(page), `${where} scrolls sideways`).toEqual([]);
        const popup = page.locator("dialog[open]").last();
        const shown = (await popup.count()) ? popup : page.locator("main");
        expect.soft(await tooSmall(shown), `${where}: too small to tap`).toEqual([]);
        if (width < 640) expect.soft(await notCards(page), `${where}: tables as cards`).toEqual([]);
      }
    }
  });

// What opens when each button is pressed.
/** These only read before they open. Everything else that a button sends is stopped, so nothing is saved or asked. */
const readsFirst = /^(Change limits|Choose task|Edit|View|Pick another)/;
/** These must open something. The others act at once, or change what the page shows. */
const mustOpen =
  /^(Add (a|an|area|card|dependency|location|task|to)\b|Archive|Create rule|Delete|Download|Edit|Hand over|Legend|Make|New |Rename|Request|Save (as|view)|Schedule|Set parent|Use$)/;
for (let part = 0; part < PARTS; part++)
  test(`every pop-up fills a phone and can be tapped, ${part + 1} of ${PARTS}`, async ({ page }) => {
    test.setTimeout(300_000);
    await openAsDemoPerson(page, "arjun.m", "/mon-home");
    let mayAsk = false;
    await page.route("**/*", (route) =>
      route.request().method() === "POST" && !mayAsk ? route.abort() : route.fallback(),
    );
    const popup = page.locator("dialog[open]");
    const opened: string[] = [];
    const shut: string[] = [];
    for (const address of await partOf(part)) {
      /** What each button says, without the names and numbers of its row, and marks it with its place. */
      const start = async () => {
        await open(page, address);
        await resize(page, 360);
        return page.locator("main button:enabled").evaluateAll((all) =>
          all.map((one, place) => {
            one.setAttribute("data-place", String(place));
            const words = one.getAttribute("aria-label") ?? one.textContent ?? "";
            return one.checkVisibility() ? words.replace(/\d.*| (of|for|from) .*/, "").slice(0, 25) : "";
          }),
        );
      };
      let named = await start();
      for (const name of new Set(named.filter(Boolean))) {
        const where = `${address}: ${name}`;
        let button = page.locator(`main button[data-place="${named.indexOf(name)}"]`);
        // An earlier button can have changed the page, such as a filter.
        if (!(await button.isVisible()) || !(await button.isEnabled())) {
          named = await start();
          button = page.locator(`main button[data-place="${named.indexOf(name)}"]`);
        }
        mayAsk = readsFirst.test(name);
        await button.click();
        await popup
          .first()
          .waitFor({ timeout: mayAsk ? 5000 : 250 })
          .catch(() => {});
        mayAsk = false;
        await resize(page, 360);
        if (await popup.count()) {
          opened.push(where);
          expect
            .soft(await popup.last().locator(".box").first().boundingBox(), where)
            .toMatchObject({ x: 0, y: 0, width: 360 });
          expect.soft(await tooSmall(popup.last()), where).toEqual([]);
          await page.keyboard.press("Escape");
        } else {
          shut.push(where);
          expect.soft(await tooSmall(page.locator("main")), where).toEqual([]);
        }
        expect.soft(await tooWide(page), where).toEqual([]);
        if ((await popup.count()) || new URL(page.url()).pathname !== address) named = await start();
      }
    }
    expect(shut.filter((where) => mustOpen.test(where.slice(where.indexOf(": ") + 2)))).toEqual([]);
    expect(opened.length).toBeGreaterThan(5);
  });
