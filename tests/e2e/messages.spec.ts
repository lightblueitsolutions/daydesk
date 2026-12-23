import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { expectEasyToUse } from "./easy-to-use";
import { as, newTask, office, press, toast } from "./office";
import { box, emailsTo, flip, newestEmailTo, signIn, sql } from "./people";
import { pushBrowser } from "./push";
import { testCronSecret } from "./stand-ins";

// The small browser of the other tests refuses every notification.
test.use({ channel: "chromium" });

const tick = (request: APIRequestContext) =>
  request.get("/api/jobs", { headers: { authorization: `Bearer ${testCronSecret}` } });
const choice = (page: Page, name: string) => page.getByRole("switch", { name, exact: true });
const event = (page: Page, name: string) => page.getByRole("row", { name: new RegExp(name) });

test("a task tells its person in the browser that allowed it, and stops when they sign out", async ({
  browser,
  request,
}) => {
  const { admin, employee } = await office();
  const page = await as(browser, admin, "/work-tasks");
  const theirs = await (await browser.newContext()).newPage();
  const { told } = await pushBrowser(theirs);
  await signIn(theirs, employee.username);
  await expect(theirs).toHaveURL(/work-my/);
  await theirs.goto("/me-profile");
  const mine = choice(theirs, "Browser notifications");
  await expect(mine).not.toBeChecked();
  await flip(mine);
  await toast(theirs, "Browser notifications on");
  await expect(mine).toBeChecked();

  await newTask(page, "Renew the internet plan", "Kiran Test");
  const sent = async (times: number) => {
    await expect
      .poll(async () => {
        await tick(request);
        return (await told()).length;
      })
      .toBe(times);
    return (await told()).at(-1)!;
  };
  const first = await sent(1);
  expect(first).toMatchObject({ title: "Task assigned to you", body: "TSK-0001 Renew the internet plan" });
  expect(first.link).toMatch(/^http:\/\/[^/]+\/task-TSK-0001$/);
  // Task emails about a new task are off until the company switches them on.
  expect(await emailsTo(employee.email)).toEqual([]);

  await test.step("the browser shows it, and a click opens the task", async () => {
    const devTools = await theirs.context().newCDPSession(theirs);
    const known = new Promise<string>((found) =>
      devTools.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
        if (registrations[0]) found(registrations[0].registrationId);
      }),
    );
    await devTools.send("ServiceWorker.enable");
    const { origin } = new URL(theirs.url());
    const registrationId = await known;
    const shown = async () => {
      // A busy browser can drop what comes from its tools, and doesn't say so. The same message twice still shows once.
      await devTools.send("ServiceWorker.deliverPushMessage", { origin, registrationId, data: JSON.stringify(first) });
      return theirs.evaluate(async () => {
        const here = await navigator.serviceWorker.getRegistration();
        return (await here!.getNotifications()).map(({ title, body, data }) => [title, body, data.link]);
      });
    };
    await expect.poll(shown).toEqual([[first.title, first.body, first.link]]);
  });

  await theirs.context().clearCookies({ name: /sign-in/ });
  await sql("update public.sessions set ended_at = now() where user_id = $1", [employee.id]);
  await newTask(page, "While signed out", "Kiran Test");
  await signIn(theirs, employee.username);
  await expect(theirs).toHaveURL(/work-my/);
  await newTask(page, "Order new boxes", "Kiran Test");
  expect((await sent(2)).body).toBe("TSK-0003 Order new boxes");

  await theirs.goto("/me-profile");
  await expect(mine).toBeChecked();
  await flip(mine);
  await toast(theirs, "Browser notifications off");
  await expect(mine).not.toBeChecked();
  await newTask(page, "Water the plants", "Kiran Test");
  await tick(request);
  expect(await told()).toHaveLength(2);
});

test("a browser that took its permission back is forgotten", async ({ browser, request }) => {
  const { admin, employee } = await office();
  const page = await as(browser, admin, "/work-tasks");
  const theirs = await (await browser.newContext()).newPage();
  await pushBrowser(theirs, { gone: true });
  await signIn(theirs, employee.username);
  await expect(theirs).toHaveURL(/work-my/);
  await theirs.goto("/me-profile");
  await flip(choice(theirs, "Browser notifications"));
  await toast(theirs, "Browser notifications on");
  await newTask(page, "Renew the internet plan", "Kiran Test");
  await expect
    .poll(async () => {
      await tick(request);
      await theirs.reload();
      return choice(theirs, "Browser notifications").isChecked();
    })
    .toBe(false);
});

test("an Admin rewords a message and switches channels, and everyone gets those words", async ({
  browser,
  request,
}) => {
  const { admin, employee } = await office();
  const page = await as(browser, admin, "/set-home");
  await page
    .getByRole("link", { name: /Template Master/ })
    .first()
    .click();
  await expect(page).toHaveURL(/set-templates$/);
  await expect(page.getByRole("tab")).toHaveText([
    /^Messages25$/,
    "Channels",
    /^Task and project templates\d+$/,
    "Delivery log",
  ]);
  await expectEasyToUse(page, "Template Master");

  await page.getByRole("button", { name: "Work", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(7);
  await box(page, "Search events").fill("assigned");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(event(page, "Task assigned to you")).toContainText("Push notification");
  await expect(event(page, "Task assigned to you")).toContainText("Default");
  await event(page, "Task assigned to you").getByRole("link").click();
  await expect(page).toHaveURL(/tpl-task\.assigned$/);
  await expectEasyToUse(page, "One message");

  await test.step("a placeholder that this event doesn't have is refused and named", async () => {
    await box(page, "Subject").fill("New: {{task_name}} {{pc_name}}");
    await press(page, "Save");
    await expect(page.getByRole("dialog")).toContainText("{{pc_name}} is not a placeholder for this event.");
    await press(page, "OK");
  });

  await flip(choice(page, "Email"));
  await box(page, "Subject").fill("");
  await page.getByRole("button", { name: "{{task_name}}", exact: true }).click();
  await expect(box(page, "Subject")).toHaveValue("{{task_name}}");
  await expect(page.getByText("P001-TSK-004 Confirm shipping bill").first()).toBeVisible();
  await press(page, "Save");
  await toast(page, "Saved");
  await page.reload();
  await expect(box(page, "Subject")).toHaveValue("{{task_name}}");
  await expect(choice(page, "Email")).toBeChecked();

  await page.goto("/work-tasks");
  await newTask(page, "Renew the internet plan", "Kiran Test");
  await tick(request);
  expect((await newestEmailTo(employee.email)).subject).toBe("TSK-0001 Renew the internet plan");

  await test.step("the delivery log says so, and why the browser got nothing", async () => {
    await page.goto("/set-templates?tab=log");
    await expect(page.getByRole("row", { name: /task\.assigned Email Kiran Test Sent/ })).toBeVisible();
    await expect(
      page.getByRole("row", { name: /task\.assigned Push Kiran Test Not allowed in browser yet/ }),
    ).toBeVisible();
    await expectEasyToUse(page, "Delivery log");
  });

  await test.step("back to DayDesk's own words", async () => {
    await page.goto("/tpl-task.assigned");
    await press(page, "Reset to default");
    await toast(page, "Back to the default wording");
    await expect(box(page, "Subject")).toHaveValue("Task assigned to you: {{task_name}}");
  });

  await test.step("a channel that is off for the company sends nothing", async () => {
    await page.goto("/set-templates?tab=channels");
    await expectEasyToUse(page, "Channels");
    await flip(choice(page, "Email"));
    await toast(page, "Email off for the company");
    await flip(choice(page, "SMS"));
    await expect(page.getByRole("dialog")).toContainText("In India every SMS template must be registered (DLT)");
    await press(page, "Turn SMS on");
    await expect(choice(page, "SMS")).toBeChecked();
    await page.goto("/tpl-task.assigned");
    await expect(page.getByText("Email is off for the company, so this won't send.")).toBeVisible();
    await page.goto("/work-tasks");
    await newTask(page, "Order new boxes", "Kiran Test");
    await tick(request);
    expect(await emailsTo(employee.email)).toHaveLength(1);
  });

  // A code still reaches people who can't sign in otherwise.
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto("/sign-in/code");
  await box(visitor, "Username or email").fill(employee.username);
  await visitor.getByRole("button", { name: /code/i }).first().click();
  expect((await newestEmailTo(employee.email, 2)).subject).toMatch(/^DayDesk: your sign-in code is \d{6}$/);
});

test("Notifications says who hears about each alert, and each person chooses their own emails", async ({ browser }) => {
  const { admin, manager, employee } = await office();
  const page = await as(browser, admin, "/set-notifications");
  await expect(page.locator("tbody tr").first()).toContainText("Late login");
  await expect(page.getByRole("row", { name: /Over break/ })).toContainText("Manager");
  await expectEasyToUse(page, "Notifications");
  await flip(choice(page, "Over break"));
  await toast(page, "Over break off: this alert isn't raised any more");
  await flip(choice(page, "Browser notifications for tasks"));
  await toast(page, "Browser notifications off");
  await page.reload();
  await expect(choice(page, "Over break")).not.toBeChecked();
  await expect(choice(page, "Browser notifications for tasks")).not.toBeChecked();

  const theirs = await as(browser, manager, "/set-notifications");
  await expect(theirs).toHaveURL(/set-home$/);
  await theirs.goto("/set-templates");
  await expect(theirs).toHaveURL(/set-home$/);
  await theirs.goto("/tpl-task.assigned");
  await expect(theirs).toHaveURL(/set-home$/);
  await theirs.goto("/me-profile");
  await expect(choice(theirs, "Daily summary")).not.toBeChecked();
  await flip(choice(theirs, "Daily summary"));
  await toast(theirs, "Daily summary on");
  await flip(choice(theirs, "Email notifications for tasks"));
  await toast(theirs, "Email notifications for tasks off");
  await theirs.reload();
  await expect(choice(theirs, "Daily summary")).toBeChecked();
  await expect(choice(theirs, "Email notifications for tasks")).not.toBeChecked();
  await expectEasyToUse(theirs, "My profile");

  const other = await as(browser, employee, "/me-profile");
  await expect(choice(other, "Email notifications for tasks")).toBeChecked();
  await expect(choice(other, "Daily summary")).toHaveCount(0);
});
