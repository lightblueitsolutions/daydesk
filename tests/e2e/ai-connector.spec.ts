import { createHash } from "node:crypto";
import { expect, test, type Page } from "./test";
import { aiApp, back, connectApp, link, openBack, site } from "./ai-app";
import { fetched } from "./downloads";
import { expectEasyToUse } from "./easy-to-use";
import { as, office, press, toast } from "./office";
import { previewPort } from "./stand-ins";
import { box, flip, giveApp, newCustomer, password, sql } from "./people";
import { menuLink } from "./menu";

/** The page that is open. The one before it stays in the document, hidden. */
const main = (page: Page) => page.locator("main").filter({ visible: true });
const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });
const allowRole = (company: string, base: string, is = true) =>
  sql("update public.roles set ai_allowed = $3 where entity_id = $1 and base = $2", [company, base, is]);
const switchOn = (person: { id: string }) =>
  sql("update public.user_logins set ai_on = true where user_id = $1", [person.id]);
const activityOf = (person: { id: string }) =>
  sql("select tool, about, result from public.ai_activity where person_id = $1 order by created_at", [person.id]);
const figure = (page: Page, label: string) =>
  main(page)
    .locator(".kpi")
    .filter({ has: page.locator(".label").getByText(label, { exact: true }) })
    .locator(".metric");
const popup = (page: Page, name: string) => page.getByRole("dialog").getByRole("button", { name, exact: true });

test("a person switches it on, connects their assistant, and it works as they do until they end it", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const { customer, manager, employee } = await office();
  await allowRole(customer.id, "manager");

  // An Employee's role hasn't got it: no menu entry, and no page.
  const theirs = await as(browser, employee, "/me-profile");
  await expect(menuLink(theirs, "My profile")).toBeVisible();
  await expect(theirs.locator(".side").getByRole("link", { name: "AI Assistant" })).toHaveCount(0);
  await theirs.goto("/me-ai");
  await expect(heading(theirs, "Page not found")).toBeVisible();

  const page = await as(browser, manager, "/me-profile");
  await page.locator(".side").getByRole("link", { name: "AI Assistant" }).click();
  await expect(heading(page, "AI Assistant")).toBeVisible();
  await expect(main(page)).toContainText("Off. Nothing can connect until you switch it on.");
  await expect(main(page)).not.toContainText("/connect-ai");
  await expect(main(page)).toContainText("Switch AI access on first.");
  await expect(main(page).locator(".kpis")).toHaveCount(0);
  await expectEasyToUse(page, "AI Assistant, off");

  // While it is off, an app is told so.
  const app = aiApp("current", "Desk Helper");
  await openBack(page);
  const asks = await app.ask();
  await page.goto(asks);
  await expect(heading(page, "Can't connect Desk Helper")).toBeVisible();
  await expect(main(page)).toContainText("Your AI access is off.");
  await page.getByRole("link", { name: "Open AI Assistant" }).click();
  await flip(page.getByRole("switch", { name: "AI access" }));
  await toast(page, "AI access on");
  await expect(main(page)).toContainText(link);
  await expect(main(page)).toContainText("Not connected yet");
  await expect(figure(page, "Used in 30 days")).toHaveText("0 times");
  await expectEasyToUse(page, "AI Assistant, on");

  // The steps of the chosen app, with the link filled in where the app takes it.
  const guide = main(page).locator(".ai-guide");
  await expect(guide).toContainText("Connect Claude");
  await page.getByRole("button", { name: /^Cursor/ }).click();
  await expect(page.getByRole("button", { name: /^Cursor/ })).toHaveAttribute("aria-pressed", "true");
  await expect(guide).toContainText("Connect Cursor");
  const opens = new URL((await guide.getByRole("link", { name: "Add to Cursor" }).getAttribute("href"))!);
  expect(JSON.parse(atob(opens.searchParams.get("config")!))).toEqual({ url: link });
  await page.getByRole("button", { name: /^Claude Code/ }).click();
  await expect(guide).toContainText(`claude mcp add --scope user --transport http daydesk ${link}`);

  // Questions of one kind, and one of them copied as it stands.
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Get things done", exact: true }).click();
  await page.getByRole("button", { name: "Copy: Write an update" }).click();
  await toast(page, "Copied. Fill in the part in brackets.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^Add a comment to task \[P001-TSK-001\]/);

  await page.goto(asks);
  await expect(heading(page, "Connect Desk Helper to DayDesk")).toBeVisible();
  for (const words of ["Mira Test", "Test Traders", "ai.example"]) await expect(main(page)).toContainText(words);
  await expectEasyToUse(page, "Connect");
  await press(page, "Allow");
  await page.waitForURL(`${back}*`);
  await app.take(page.url());

  expect((await app.tools()).length).toBeGreaterThan(10);
  expect(await app.use("about_me")).toMatchObject({ name: "Mira Test", role: "Manager", company: "Test Traders" });
  const made = await app.use("add_task", { title: "Order fifty boxes" });
  expect(made.task).toMatch(/-?TSK-\d+/);
  const code = String(made.task);
  expect(await app.use("read_task", { task: code })).toMatchObject({ title: "Order fifty boxes" });
  expect(await app.use("read_task", { task: "P999-TSK-001" })).toEqual({
    refused: "There is nothing with this name or number that this person can see.",
  });

  await page.goto("/me-ai");
  await expect(main(page)).toContainText("1 assistant connected");
  await expect(page.getByRole("button", { name: /^Another app/ })).toContainText("Connected");
  await expect(figure(page, "Used in 30 days")).toHaveText("4 times");
  await expect(figure(page, "Looked up")).toHaveText("2");
  await expect(figure(page, "Changed")).toHaveText("1");
  await expect(main(page)).toContainText("1 more refused or didn't work");
  await expect(main(page).locator(".ai-days .c").last()).toHaveAttribute(
    "aria-label",
    /Looked up 2, Changed 1, Refused or didn't work 1$/,
  );
  const line = main(page).locator(".setrow").filter({ hasText: "Desk Helper" });
  await expect(line).toContainText("4 actions in the last 7 days");
  await line.getByRole("link", { name: "View activity" }).click();
  await expect(page).toHaveURL(/assistant=/);
  await expect(box(page, "AI app")).not.toHaveValue("");
  const list = main(page).locator("#activity");
  await expect(list.locator("tbody tr")).toHaveCount(5);
  await page.getByRole("button", { name: "Changed", exact: true }).click();
  await expect(list.locator("tbody tr")).toHaveCount(1);
  await expect(list.locator("tbody tr")).toContainText(["Add a task"]);
  await expect(list.locator("tbody tr")).toContainText([code]);
  await expectEasyToUse(page, "AI Assistant, used");

  await line.getByRole("button", { name: "Disconnect" }).click();
  await popup(page, "Disconnect").click();
  await toast(page, "Disconnected");
  await expect(main(page)).toContainText("Not connected yet");
  // At once, and the app is sent to the sign-in again.
  await expect(app.use("about_me")).rejects.toThrow();
  expect((await activityOf(manager)).map(({ tool, result }) => `${tool} ${result}`)).toEqual([
    "connected done",
    "about_me done",
    "add_task done",
    "read_task done",
    "read_task refused",
    "disconnected done",
  ]);
});

test("an app of last year works too, gets new keys by itself, and the switch ends it", async ({ browser }) => {
  const customer = await newCustomer("Older Traders");
  const owner = await customer.add("super_admin", { firstName: "Omana" });
  await switchOn(owner);
  const page = await as(browser, owner, "/me-ai");
  const app = aiApp("old");
  await connectApp(app, page);
  expect(await app.use("about_me")).toMatchObject({ name: "Omana Test", role: "Super Admin" });

  const first = app.kept.keys!.access_token;
  expect(first).toMatch(/^dda_/);
  await sql(
    `update app.ai_keys set key_until = now() - interval '1 second'
     where connection_id in (select id from public.ai_connections where person_id = $1)`,
    [owner.id],
  );
  expect(await app.use("about_me")).toMatchObject({ name: "Omana Test" });
  expect(app.kept.keys!.access_token).not.toBe(first);

  await page.goto("/me-ai");
  await flip(page.getByRole("switch", { name: "AI access" }));
  await popup(page, "Switch off").click();
  await toast(page, "AI access off");
  await expect(main(page)).not.toContainText("/connect-ai");
  await expect(app.use("about_me")).rejects.toThrow();
});

test("whoever isn't signed in does so first, with the second step, and then finds the app's question", async ({
  page,
}) => {
  const customer = await newCustomer("Careful Traders", { twoFactor: true });
  const owner = await customer.add("super_admin");
  const phone = await giveApp(owner);
  await switchOn(owner);
  const app = aiApp("current");
  await openBack(page);
  await page.goto(await app.ask());
  await expect(page).toHaveURL(/\/sign-in/);
  await box(page, "Username or email").fill(owner.username);
  await box(page, "Password").fill(password);
  await press(page, "Sign in");
  await box(page, "Code").fill(await phone.code());
  await press(page, "Verify");
  await expect(heading(page, "Connect Claude to DayDesk")).toBeVisible();
  // No is an answer too.
  await press(page, "Cancel");
  await page.waitForURL(`${back}*`);
  const answer = new URL(page.url()).searchParams;
  expect(Object.fromEntries(answer)).toEqual({ error: "access_denied", state: app.kept.state, iss: site });
  expect(await activityOf(owner)).toEqual([]);
});

test("a role without it can't connect, and what isn't an honest question gets no answer", async ({ browser }) => {
  const customer = await newCustomer("Strict Traders");
  const employee = await customer.add("employee");
  await switchOn(employee);
  const page = await as(browser, employee, "/me-profile");
  await openBack(page);
  const asks = new URL(await aiApp("current").ask());
  await page.goto(asks.href);
  await expect(main(page)).toContainText("Your role, Employee, doesn't include AI assistants. Ask your Super Admin.");
  await expect(page.getByRole("button", { name: "Allow", exact: true })).toHaveCount(0);
  await expectEasyToUse(page, "Refused for the role");
  for (const [name, value] of [
    ["client_id", "00000000-0000-4000-8000-000000000000"],
    ["client_id", "'; drop table"],
    ["redirect_uri", "https://elsewhere.example/back"],
    ["redirect_uri", "javascript:alert(1)"],
    ["code_challenge", "short"],
    ["code_challenge_method", "plain"],
    ["response_type", "token"],
    ["resource", "https://elsewhere.example/connect-ai"],
  ] as const) {
    const changed = new URL(asks);
    changed.searchParams.set(name, value);
    await page.goto(changed.href);
    await expect(heading(page, "This request can't be used"), `${name}=${value}`).toBeVisible();
    await expect(page.locator(`a[href*="elsewhere"], a[href^="javascript"]`)).toHaveCount(0);
  }
});

test("the address says where to sign in, and refuses every other way in", async ({ page, request }) => {
  const ask = { jsonrpc: "2.0", id: 1, method: "tools/list" };
  const headers = { accept: "application/json, text/event-stream" };
  for (const authorization of ["", "Bearer dda_made-up", `Bearer dda_${"0".repeat(64)}`, "Basic YTpi"]) {
    const answer = await request.post(link, {
      data: ask,
      headers: { ...headers, ...(authorization && { authorization }) },
    });
    expect(answer.status(), authorization).toBe(401);
    expect(answer.headers()["www-authenticate"]).toContain(
      `resource_metadata="${site}/.well-known/oauth-protected-resource/connect-ai"`,
    );
    expect(await answer.text()).toBe("");
  }
  // A key in the address would end up in logs.
  expect((await request.post(`${link}?access_token=dda_${"0".repeat(64)}`, { data: ask, headers })).status()).toBe(401);
  expect(
    (await request.post(link, { data: ask, headers: { ...headers, origin: "https://elsewhere.example" } })).status(),
  ).toBe(403);

  const about = await (await request.get("/.well-known/oauth-protected-resource/connect-ai")).json();
  expect(about).toMatchObject({ resource: link, authorization_servers: [site] });
  expect((await request.get("/.well-known/oauth-protected-resource/other")).status()).toBe(404);
  expect(await (await request.get("/.well-known/oauth-authorization-server")).json()).toMatchObject({
    issuer: site,
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
  });

  for (const redirect_uris of [
    undefined,
    [],
    ["http://elsewhere.example/"],
    ["javascript:alert(1)"],
    ["https://a.example/#x"],
    ["https://me@a.example/"],
    ["data:text/html,x"],
    Array(6).fill(back),
  ])
    expect(
      (await request.post("/api/connect-ai/register", { data: { client_name: "Bad", redirect_uris } })).status(),
      String(redirect_uris),
    ).toBe(400);
  expect((await request.post("/api/connect-ai/register", { data: `"${"x".repeat(20_000)}"` })).status()).toBe(400);
  expect((await request.get("/api/connect-ai/register")).status()).toBe(405);
  for (const form of [
    {},
    { client_id: "x" },
    { client_id: "00000000-0000-4000-8000-000000000000", grant_type: "password" },
    { client_id: "00000000-0000-4000-8000-000000000000", grant_type: "refresh_token", refresh_token: "x" },
    {
      client_id: "00000000-0000-4000-8000-000000000000",
      grant_type: "authorization_code",
      code: "x",
      code_verifier: "x".repeat(43),
      redirect_uri: back,
    },
  ] as Record<string, string>[]) {
    const answer = await request.post("/api/connect-ai/token", { form });
    expect(answer.status()).toBe(400);
    expect(answer.headers()["cache-control"]).toContain("no-store");
  }
  // The same answer for a key that nobody has.
  expect((await request.post("/api/connect-ai/revoke", { form: { token: "dda_x" } })).status()).toBe(200);
  // The other ways to ask: nothing is kept open, and nothing is ended.
  expect((await request.get(link, { headers })).status()).toBe(401);
  expect((await request.delete(link)).status()).toBe(401);
  // A person who opens the link in their browser finds the page about it.
  await page.goto(link);
  await expect(page).toHaveURL(/\/sign-in/);
});

test("a stolen code is no use, and a preview of the site has no connector", async ({ browser, request }) => {
  const customer = await newCustomer("Stolen Traders");
  const owner = await customer.add("super_admin");
  await switchOn(owner);
  const page = await as(browser, owner, "/me-ai");
  await openBack(page);
  const app = aiApp("current");
  await page.goto(await app.ask());
  await press(page, "Allow");
  await page.waitForURL(`${back}*`);
  const code = new URL(page.url()).searchParams.get("code")!;
  const steal = (form: Record<string, string>) =>
    request.post("/api/connect-ai/token", {
      form: {
        grant_type: "authorization_code",
        client_id: String(app.kept.app!.client_id),
        redirect_uri: back,
        code,
        ...form,
      },
    });
  expect((await steal({ code_verifier: "a".repeat(43) })).status()).toBe(400);
  expect(await sql("select id from public.ai_connections where person_id = $1", [owner.id])).toEqual([]);
  // The app itself still gets in with it, once. When the code comes a second time, somebody else has it too, and it all ends.
  await app.take(page.url());
  expect(await app.use("about_me")).toMatchObject({ role: "Super Admin" });
  expect((await steal({ code_verifier: app.kept.proof! })).status()).toBe(400);
  await expect(app.use("about_me")).rejects.toThrow();
  const preview = `http://127.0.0.1:${previewPort}`;
  for (const address of [
    "/connect-ai",
    "/.well-known/oauth-authorization-server",
    "/.well-known/oauth-protected-resource",
  ])
    expect((await request.get(preview + address)).status(), address).toBe(404);
  for (const name of ["register", "token", "revoke"])
    expect((await request.post(`${preview}/api/connect-ai/${name}`)).status(), name).toBe(404);
  expect(createHash("sha256").update(app.kept.proof!).digest("base64url")).toBe(
    app.kept.went!.searchParams.get("code_challenge"),
  );
});

test("the Super Admin allows it by role, sees every assistant and what it did, and ends them", async ({ browser }) => {
  test.setTimeout(90_000);
  const customer = await newCustomer("Watchful Traders");
  const owner = await customer.add("super_admin", { firstName: "Omana" });
  const admin = await customer.add("admin", { firstName: "Arun" });
  const manager = await customer.add("manager", { firstName: "Mira" });
  await switchOn(manager);
  const page = await as(browser, owner, "/set-home");
  await page
    .locator("main")
    .getByRole("link", { name: /AI Connector/ })
    .click();
  await expect(heading(page, "AI Connector (MCP)")).toBeVisible();
  const own = page.getByRole("switch", { name: "AI connector for Super Admin" });
  await expect(own).toBeChecked();
  await expect(own).toBeDisabled();
  for (const role of ["Admin", "Manager", "Employee"])
    await expect(page.getByRole("switch", { name: `AI connector for ${role}`, exact: true })).not.toBeChecked();
  await flip(page.getByRole("switch", { name: "AI connector for Manager" }));
  await toast(page, "AI connector allowed for this role");

  const theirs = await as(browser, manager, "/me-ai");
  const app = aiApp("current", "<b>Claude</b>");
  await connectApp(app, theirs);
  await app.use("my_work");
  await page.reload();
  await expect(main(page).locator("dd").nth(2)).toHaveText("1 person");
  const connected = main(page).locator(".card").filter({ hasText: "Connected assistants" }).locator("tbody tr");
  await expect(connected).toContainText("Mira Test");
  await expect(connected).toContainText("<b>Claude</b>");
  await expect(
    main(page).locator(".card").filter({ hasText: "AI activity" }).locator("tbody tr").first(),
  ).toContainText("My work");
  await expect(figure(page, "Looked up")).toHaveText("1");
  await expect(main(page)).toContainText("Used by 1 person in 30 days");
  await expectEasyToUse(page, "AI Connector");
  const { name, file } = await fetched(page, "Download", "xlsx");
  expect(name).toMatch(/^AI-?activity|ai-activity/i);
  expect(file.length).toBeGreaterThan(2000);

  // An Admin sees the switches, and nobody's assistant.
  const admins = await as(browser, admin, "/set-mcp");
  await expect(main(admins).locator("dd").nth(2)).toHaveText("1 person");
  await expect(main(admins)).not.toContainText("Mira Test");
  await expect(main(admins)).not.toContainText("AI activity");
  await expect(main(admins).locator(".kpis")).toHaveCount(0);
  // Their role hasn't got it, so the page with the steps isn't theirs either.
  await expect(main(admins).getByRole("link", { name: "Open AI Assistant" })).toHaveCount(0);
  expect(
    (await admins.request.get("/report/ai-activity/download?format=xlsx")).headers()["content-type"],
  ).not.toContain("sheet");

  await connected.getByRole("button", { name: "Disconnect" }).click();
  await popup(page, "Disconnect").click();
  await toast(page, "Disconnected");
  await expect(app.use("my_work")).rejects.toThrow();

  // The same switch stands in Role Master. Switching it off ends what is connected; switching it on brings nothing back.
  await connectApp(app, theirs);
  await page.goto("/set-roles");
  await page.getByRole("button", { name: "Manager", exact: true }).click();
  const inRole = page.getByRole("switch", { name: "AI connector for Manager" });
  await expect(inRole).toBeChecked();
  await flip(inRole);
  await toast(page, "AI connector off for this role");
  await expect(app.use("my_work")).rejects.toThrow();
  await flip(inRole);
  await toast(page, "AI connector allowed for this role");
  await expect(app.use("my_work")).rejects.toThrow();
});
