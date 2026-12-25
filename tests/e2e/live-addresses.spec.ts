import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer, request as ask, type Server } from "node:http";
import { createServer as createHttpsServer, type Server as HttpsServer } from "node:https";
import { connect, type AddressInfo, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Browser, Page } from "@playwright/test";
import { newProject, newTask, office, press } from "./office";
import { box, newCustomer, openedLast, password, sql } from "./people";
import { sitePort } from "./stand-ins";
import { expect, test } from "./test";
import { menuArea, menuLink } from "./menu";

// Only the live addresses lead from one to another and share a sign-in. This browser asks for all of them here, by way
// of a proxy of the test's own, so nothing reaches the real ones.
let site: HttpsServer;
let proxy: Server;

test.beforeAll(async () => {
  const folder = mkdtempSync(join(tmpdir(), "daydesk-"));
  const [key, cert] = [join(folder, "key.pem"), join(folder, "cert.pem")];
  const made = ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=daydesk.in"];
  execFileSync("openssl", [...made, "-keyout", key, "-out", cert], { stdio: "ignore" });
  site = createHttpsServer({ key: readFileSync(key), cert: readFileSync(cert) }, (asked, answer) => {
    const { method, url, headers } = asked;
    const sent = { ...headers, "x-forwarded-proto": "https" };
    const on = ask({ port: sitePort, host: "127.0.0.1", method, path: url, headers: sent }, (got) => {
      answer.writeHead(got.statusCode!, got.headers);
      got.pipe(answer);
    });
    on.on("error", () => answer.destroy());
    asked.pipe(on);
  });
  await ready(site);
  proxy = createServer().on("connect", (_asked, browserSide: Socket) => {
    const siteSide = connect(portOf(site), "127.0.0.1", () => browserSide.write("HTTP/1.1 200 OK\r\n\r\n"));
    siteSide.pipe(browserSide).pipe(siteSide);
    siteSide.on("error", () => browserSide.destroy());
    browserSide.on("error", () => siteSide.destroy());
  });
  await ready(proxy);
});
test.afterAll(() => {
  proxy.close();
  site.closeAllConnections();
  site.close();
});

const ready = (server: Server | HttpsServer) =>
  new Promise<void>((done) => server.listen(0, "127.0.0.1", () => done()));
const portOf = (server: Server | HttpsServer) => (server.address() as AddressInfo).port;
const open = async (browser: Browser) => {
  const there = { proxy: { server: `http://127.0.0.1:${portOf(proxy)}` }, ignoreHTTPSErrors: true };
  return (await browser.newContext(there)).newPage();
};
async function signInAt(page: Page, address: string, person: { username: string }) {
  await page.goto(address);
  await expect(page).toHaveURL(/\/sign-in(\?|$)/);
  await box(page, "Username or email").fill(person.username);
  await box(page, "Password").fill(password);
  await press(page, "Sign in");
}
const [www, monitor, work] = ["www", "monitor", "work"].map((name) => `https://${name}.daydesk.in`) as [
  string,
  string,
  string,
];

test("one sign-in holds at every address, for someone with both modules", async ({ browser }) => {
  const manager = await (await newCustomer()).add("manager");
  const page = await open(browser);
  await signInAt(page, www, manager);
  await expect(page).toHaveURL(`${monitor}/mon-home`);
  const areas = page.getByRole("navigation", { name: "Areas" });
  await areas.getByRole("link", { name: "Work" }).click();
  await expect(page).toHaveURL(`${work}/work-home`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // Each address opens its own module, and the plain one the module used last.
  await page.goto(monitor);
  await expect(page).toHaveURL(`${monitor}/mon-home`);
  await page.goto(work);
  await expect(page).toHaveURL(`${work}/work-home`);
  await openedLast(page, "work");
  await page.goto(www);
  await expect(page).toHaveURL(`${work}/work-home`);
  // Signing out counts everywhere too.
  await page.locator(".side").getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(`${work}/sign-in`);
  await page.goto(monitor);
  await expect(page).toHaveURL(`${monitor}/sign-in`);

  await signInAt(page, `${monitor}/work-tasks`, manager);
  await expect(page).toHaveURL(`${work}/work-tasks`);
});

test("on a phone the menu stays open on the way from one address to the other, once", async ({ browser }) => {
  const manager = await (await newCustomer()).add("manager");
  const page = await open(browser);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInAt(page, monitor, manager);
  const title = page.locator(".m-head b");
  await page.getByRole("button", { name: "Open menu" }).click();
  await expect(title).toHaveText("Monitor");
  await menuArea(page, "Work").click();
  await expect(page).toHaveURL(`${work}/work-home`);
  await expect(title).toHaveText("Work");
  await expect(title).toBeVisible();
  await menuLink(page, "Projects").click();
  await expect(page).toHaveURL(`${work}/work-projects`);
  await expect(title).toBeHidden();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Projects" })).toBeVisible();
  await expect(title).toBeHidden();
});

test("a Background-mode employee works in Work as usual, whichever address they used", async ({ browser }) => {
  test.setTimeout(90_000);
  const { employee, manager } = await office();
  await sql("update public.users set is_monitored = true, mode_override = 'background' where id = $1", [employee.id]);
  const theirs = await (await browser.newContext()).newPage();
  await theirs.goto("/sign-in");
  await box(theirs, "Username or email").fill(manager.username);
  await box(theirs, "Password").fill(password);
  await press(theirs, "Sign in");
  await theirs.waitForURL("/mon-home");
  await newProject(theirs, "Container booking");
  await newTask(theirs, "Book two containers", "Kiran Test");

  for (const address of [www, monitor, work]) {
    const page = await open(browser);
    await signInAt(page, address, employee);
    await expect(page).toHaveURL(`${work}/work-my`);
    await expect(page.locator(".toast.on")).toHaveText("Signed in as Kiran Test");
    // With one module there is nothing to choose.
    await expect(menuLink(page, "My Work")).toBeVisible();
    await expect(page.locator(".m-bar a .m-name")).toHaveText(["Work", "Me"]);
    await expect(page.getByRole("link", { name: /Monitor/ })).toHaveCount(0);
    const line = page.locator("main tr").filter({ visible: true, hasText: "Book two containers" });
    await line.getByRole("button", { name: /^(Start|Resume)$/ }).click();
    await expect(page.locator(".runbar").filter({ visible: true })).toContainText("Book two containers");
    await page.locator(".runbar").filter({ visible: true }).getByRole("button", { name: "Stop" }).click();
    await expect(page.locator(".runbar").filter({ visible: true })).toHaveCount(0);
    for (const next of ["/task-P001-TSK-001", "/work-timesheets", "/work-eod"]) {
      await page.goto(`${work}${next}`);
      await expect(page).toHaveURL(`${work}${next}`);
      await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("Page not found");
      await expect(page.locator("main")).not.toContainText(/monitoring|capture|screenshot|tracked|idle|productivity/i);
    }
    await page.context().close();
  }
});
