import { expect, test, type Page } from "./test";
import { openPrototype } from "../pictures/compare";
import { expectEasyToUse } from "./easy-to-use";
import { menuGroup, menuLink } from "./menu";
import { as, press, toast } from "./office";
import { box, emailsTo, newCustomer, openAsDemoPerson, sql } from "./people";
import { expectSame, sizes } from "./same-picture";

const support = "support@daydesk.in";
const note = (page: Page) => page.getByRole("main").getByRole("status");
const problem = (page: Page) => page.getByRole("main").getByRole("alert");
/** What arrived from one person. Other tests write to the same address. */
const requestsOf = async (email: string) => (await emailsTo(support)).filter(({ replyTo }) => replyTo === email);
const orgIdOf = async (customer: { id: string }) =>
  (await sql<{ org_id: string }>("select org_id from public.entities where id = $1", [customer.id]))[0]!.org_id;

test("an employee writes to DayDesk support, and the email says who they are and who gets the answer", async ({
  browser,
}) => {
  const customer = await newCustomer();
  const employee = await customer.add("employee", { firstName: "Kiran" });
  const orgId = await orgIdOf(customer);
  const page = await as(browser, employee, "/work-my");
  await menuGroup(page, "Me").click();
  await menuLink(page, "Support").click();
  await expect(page.getByRole("heading", { name: "Support", exact: true })).toBeVisible();
  await expect(note(page)).toHaveText(`The answer comes to your email inbox, ${employee.email}, not inside DayDesk.`);
  for (const [label, value] of [
    ["Organisation ID", orgId],
    ["Answer goes to", employee.email],
  ] as const) {
    await expect(box(page, label)).toHaveValue(value);
    await expect(box(page, label)).not.toBeEditable();
  }
  await expectEasyToUse(page, "Support");

  await press(page, "Send");
  await expect(page.getByText("Enter a subject of 3 to 120 letters.")).toBeVisible();
  await expect(page.getByText("Tell us what happened, in a sentence or more.")).toBeVisible();
  await expect(box(page, "Subject")).toBeFocused();

  // Someone who changes the locked boxes in their own browser changes nothing.
  for (const label of ["Organisation ID", "Answer goes to"])
    await box(page, label).evaluate((input: HTMLInputElement) => {
      input.readOnly = false;
      input.value = "someone.else@mail.test";
    });
  await box(page, "Subject").fill("The list stays empty");
  await box(page, "Content").fill("I opened My Work.\n\nNothing came.");
  await press(page, "Send");
  await toast(page, "Sent. The answer comes to your email inbox");
  await expect(note(page)).toHaveText(
    `Sent to DayDesk support. The answer comes to your email inbox, ${employee.email}, not inside DayDesk.`,
  );
  await expect(box(page, "Subject")).toHaveValue("");
  await expect(box(page, "Content")).toHaveValue("");
  await expectEasyToUse(page, "Support, sent");

  const [email, ...more] = await requestsOf(employee.email);
  expect(more).toEqual([]);
  expect(email!.subject).toBe("[DayDesk] The list stays empty");
  const [person] = await sql<{ user_number: string }>("select user_number from public.users where id = $1", [
    employee.id,
  ]);
  expect(email!.text).toBe(
    [
      "SUPPORT REQUEST",
      `Send the answer to ${employee.email}, never to a no-reply address.`,
      [
        "Product: DayDesk",
        `Organisation ID: ${orgId}`,
        "Company: Test Traders",
        "Name: Kiran Test",
        `User ID: ${person!.user_number}`,
        "Role: Employee",
        `Email: ${employee.email}`,
        "Browser: Chrome on Windows",
      ].join("\n"),
      "Subject: The list stays empty",
      "Content:\nI opened My Work.",
      "Nothing came.",
    ].join("\n\n"),
  );
});

test("when it can't be sent, the words stay and the page says where else to write", async ({ browser }) => {
  const customer = await newCustomer();
  const owner = await customer.add("super_admin", { firstName: "Omana" });
  const page = await as(browser, owner, "/me-support");
  const write = async () => {
    await box(page, "Subject").fill("The report stays empty");
    await box(page, "Content").fill("I opened Reports and nothing came.");
    await press(page, "Send");
  };
  const kept = async () => {
    await expect(problem(page).getByRole("link", { name: support })).toHaveAttribute("href", `mailto:${support}`);
    await expect(box(page, "Subject")).toHaveValue("The report stays empty");
    await expect(box(page, "Content")).toHaveValue("I opened Reports and nothing came.");
    await expect(note(page)).not.toContainText("Sent to");
  };

  // The stand-in for the email service refuses these.
  await sql("update public.user_logins set email = 'nowhere.' || email where user_id = $1", [owner.id]);
  await page.reload();
  await write();
  await expect(problem(page)).toContainText("Couldn't send it. Your words are still here. Try again.");
  await kept();
  await expectEasyToUse(page, "Support, not sent");

  await sql("update public.user_logins set email = $2 where user_id = $1", [owner.id, owner.email]);
  await press(page, "Send");
  await toast(page, "Sent. The answer comes to your email inbox");
  await expect(problem(page)).toBeEmpty();

  await sql("update app.limits set hits = 9 where key = 'support requests:' || $1", [owner.id]);
  await write();
  await expect(box(page, "Subject")).toHaveValue("");
  await write();
  await expect(problem(page)).toContainText(
    "You've tried 10 times in a day, and that is the most. Your words are still here: send them tomorrow.",
  );
  await kept();
  expect(await requestsOf(owner.email)).toHaveLength(2);
});

test("whoever comes back to the page finds an empty form that says nothing about the last request", async ({
  browser,
}) => {
  const page = await as(browser, await (await newCustomer()).add("employee"), "/me-support");
  await box(page, "Subject").fill("The list stays empty");
  await box(page, "Content").fill("I opened My Work and nothing came.");
  await press(page, "Send");
  await toast(page, "Sent. The answer comes to your email inbox");
  await expect(note(page)).toContainText("Sent to DayDesk support.");
  await menuLink(page, "My profile").click();
  await expect(page.getByRole("heading", { name: "My profile" })).toBeVisible();
  await expect(page.locator(".toast.on")).toHaveCount(0);
  await menuLink(page, "Support").click();
  await expect(page.getByRole("heading", { name: "Support", exact: true })).toBeVisible();
  await expect(note(page)).toHaveText(/^The answer comes to your email inbox/);
  await expect(page.locator(".toast.on")).toHaveCount(0);
});

test("someone who was signed out meanwhile keeps their words, and finds the way back", async ({ browser }) => {
  const employee = await (await newCustomer()).add("employee");
  const page = await as(browser, employee, "/me-support");
  await box(page, "Subject").fill("The list stays empty");
  await box(page, "Content").fill("I opened My Work and nothing came.");
  await sql("update public.sessions set ended_at = now() where user_id = $1", [employee.id]);
  await press(page, "Send");
  await expect(problem(page)).toContainText("You're signed out. Copy your words, then sign in again.");
  await expect(box(page, "Content")).toHaveValue("I opened My Work and nothing came.");
  await expect(problem(page).getByRole("link", { name: "Sign in" })).toHaveAttribute("href", /sign-in.*me-support/);
  expect(await requestsOf(employee.email)).toEqual([]);
});

test("the demo company's people have made-up addresses, so nothing leaves", async ({ page }) => {
  await openAsDemoPerson(page, "rahul.v", "/me-support");
  await box(page, "Subject").fill("The report stays empty");
  await box(page, "Content").fill("I opened Reports and nothing came.");
  await press(page, "Send");
  await expect(problem(page)).toContainText("This account has a made-up email address");
  expect((await emailsTo(support)).filter(({ replyTo }) => replyTo?.endsWith(".example"))).toEqual([]);
});

for (const theme of ["light", "dark"] as const)
  for (const size of ["desktop", "phone"] as const)
    test(`Support looks like the prototype, ${theme}, ${size}`, async ({ page, browser }) => {
      const prototype = await openPrototype(browser, "me-support", {
        theme,
        viewport: sizes[size],
        person: "40128375",
      });
      await prototype.addStyleTag({ content: ".topban { display: none !important }" });
      await page.setViewportSize(sizes[size]);
      await page.emulateMedia({ colorScheme: theme });
      await openAsDemoPerson(page, "rahul.v", "/me-support");
      await expectEasyToUse(page, "Support");
      await expectSame(page, prototype, size, { title: ".page-head", note: "main .ban", form: "main .card" });
    });

for (const colorScheme of ["light", "dark"] as const)
  test(`Support can be read and tapped on a phone, ${colorScheme}`, async ({ browser }) => {
    const employee = await (await newCustomer()).add("employee");
    const page = await as(browser, employee, "/me-support");
    await page.setViewportSize({ width: 360, height: 740 });
    await page.emulateMedia({ colorScheme });
    await expectEasyToUse(page, "Support on a phone");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  });
