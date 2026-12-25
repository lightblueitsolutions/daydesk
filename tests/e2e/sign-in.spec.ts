import { expect, test } from "./test";
import {
  box,
  codeIn,
  emailsTo,
  invitationFor,
  newCustomer,
  newestEmailTo,
  openedLast,
  openDemoPerson,
  password,
  refusedPassword,
  refusedWords,
  signIn,
  sql,
} from "./people";
import { previewPort } from "./stand-ins";

const neutral = "If this account can reset its password, a code has been sent.";

test.describe("signing in", () => {
  test("with a username or an email address opens the person's own page, and signing out ends the session", async ({
    page,
    context,
  }) => {
    const person = await (await newCustomer()).add("employee");
    await signIn(page, person.username.toUpperCase());
    await expect(page).toHaveURL("/work-my");
    await expect(page.getByRole("heading", { level: 1, name: "My Work" })).toBeVisible();
    await page.goto("/me-profile");
    await expect(page.getByRole("heading", { name: "My profile" })).toBeVisible();
    await expect(page.getByText(person.email)).toBeVisible();
    const cookies = await context.cookies();
    const ours = cookies.filter((cookie) => cookie.name.startsWith("daydesk-sign-in"));
    expect(ours.length).toBeGreaterThan(0);
    expect(ours.every((cookie) => cookie.httpOnly && cookie.sameSite === "Lax")).toBe(true);

    await page.locator(".rail").getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL("/sign-in");
    expect(
      await sql("select ended_at is not null as ended from public.sessions where user_id = $1", [person.id]),
    ).toEqual([{ ended: true }]);
    // A copy of the old cookies opens nothing: the session ended on the server too.
    await context.addCookies(cookies);
    await page.goto("/me-profile");
    await expect(page).toHaveURL(/\/sign-in\?/);

    await signIn(page, person.email);
    await expect(page).toHaveURL("/work-my");
  });

  test("works with a password from before the present rule, which asks for more", async ({ page }) => {
    const person = await (await newCustomer()).add("employee");
    await sql("update public.user_logins set new_password_until = now() + interval '1 minute' where user_id = $1", [
      person.id,
    ]);
    await sql(
      `update auth.users set encrypted_password = extensions.crypt($1, extensions.gen_salt('bf'))
       where id = (select auth_user_id from public.user_logins where user_id = $2)`,
      ["small-1", person.id],
    );
    await signIn(page, person.username, "small-1");
    await expect(page).toHaveURL("/work-my");
  });

  test("three wrong passwords mean a 15-minute wait and an email to the owner", async ({ page }) => {
    const customer = await newCustomer();
    const owner = await customer.add("super_admin", { firstName: "Omana" });
    const person = await customer.add("employee", { firstName: "Bindu" });
    await signIn(page, person.username, "wrong-1");
    const problem = page.getByRole("alert").filter({ hasText: /\w/ });
    await expect(problem).toHaveText("Sign-in details incorrect. 2 tries left before a 15-minute wait.");
    await expect(box(page, "Username or email")).toHaveValue(person.username);
    await expect(box(page, "Password")).toHaveValue("");
    await signIn(page, person.username, "wrong-2");
    await expect(problem).toHaveText("Sign-in details incorrect. 1 try left before a 15-minute wait.");
    expect(await emailsTo(owner.email)).toEqual([]);
    await signIn(page, person.username, "wrong-3");
    await expect(problem).toHaveText("Too many tries. Try again in 15 minutes.");
    const email = await newestEmailTo(owner.email);
    expect(email.subject).toBe("Wrong password 3 times: Bindu Test");
    expect(email.text).toContain("Hello Omana,");
    await signIn(page, person.username);
    await expect(problem).toHaveText("Too many tries. Try again in 15 minutes.");
    expect(await emailsTo(owner.email)).toHaveLength(1);
  });

  test("an unknown name gets the same words as a known one", async ({ page }) => {
    const unknown = `nobody.${Date.now()}`;
    const problem = page.getByRole("alert").filter({ hasText: /\w/ });
    await signIn(page, unknown, "wrong-1");
    await expect(problem).toHaveText("Sign-in details incorrect. 2 tries left before a 15-minute wait.");
    await signIn(page, unknown, "wrong-1");
    await signIn(page, unknown, "wrong-1");
    await expect(problem).toHaveText("Too many tries. Try again in 15 minutes.");
  });

  test("a lost connection says so and keeps what was typed", async ({ page, context }) => {
    await page.goto("/sign-in");
    await box(page, "Username or email").fill("asha.t");
    await box(page, "Password").fill(password);
    await context.setOffline(true);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByText("Couldn't reach DayDesk. Check your connection and try again.")).toBeVisible();
    await expect(box(page, "Username or email")).toHaveValue("asha.t");
    await expect(box(page, "Password")).toHaveValue("");
    await context.setOffline(false);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByText("Enter your password.")).toBeVisible();
  });

  test("empty boxes say what is missing and don't count as a try", async ({ page }) => {
    await page.goto("/sign-in");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByText("Enter your username or email.")).toBeVisible();
    await expect(page.getByText("Enter your password.")).toBeVisible();
    await expect(box(page, "Username or email")).toBeFocused();
  });

  test("the eye button shows and hides the password", async ({ page }) => {
    await page.goto("/sign-in");
    const secret = box(page, "Password");
    const eye = page.getByRole("button", { name: "Show password" });
    await expect(secret).toHaveAttribute("type", "password");
    await eye.click();
    await expect(secret).toHaveAttribute("type", "text");
    await eye.click();
    await expect(secret).toHaveAttribute("type", "password");
  });

  test("a person who opened a page first goes back to it", async ({ page }) => {
    const person = await (await newCustomer()).add("employee");
    await page.goto("/me-profile?from=an-email");
    await expect(page).toHaveURL("/sign-in?next=%2Fme-profile%3Ffrom%3Dan-email");
    await box(page, "Username or email").fill(person.username);
    await box(page, "Password").fill(password);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL("/me-profile?from=an-email");
  });

  test("when the session has ended the page says so, and signing in returns to it", async ({ page }) => {
    const person = await (await newCustomer()).add("employee");
    await signIn(page, person.username);
    await expect(page).toHaveURL("/work-my");
    await sql("update public.sessions set ended_at = now() where user_id = $1", [person.id]);
    await page.reload();
    await expect(page.getByText("You've been signed out. Sign in again.")).toBeVisible();
    await box(page, "Username or email").fill(person.username);
    await box(page, "Password").fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL("/work-my");
  });

  test("works before the page's scripts have loaded, and the password never goes into the address", async ({
    browser,
  }) => {
    const person = await (await newCustomer()).add("employee");
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    const addresses: string[] = [];
    page.on("request", (request) => addresses.push(request.url()));
    await signIn(page, person.username);
    await expect(page).toHaveURL("/work-my");
    expect(addresses.join()).not.toContain(password);
    await context.close();
  });

  test("someone who is signed in already skips the form", async ({ page }) => {
    const person = await (await newCustomer()).add("employee");
    await signIn(page, person.username);
    await expect(page).toHaveURL("/work-my");
    await page.goto("/sign-in");
    await expect(page).toHaveURL("/work-my");
  });
});

test.describe("both sites", () => {
  test("show the Monitoring link only to people whose role has it", async ({ page }) => {
    const customer = await newCustomer();
    const areas = page.getByRole("navigation", { name: "Areas" });
    await signIn(page, (await customer.add("employee")).username);
    await expect(areas.getByRole("link", { name: "Work" })).toBeVisible();
    await expect(areas.getByRole("link", { name: "Monitor" })).toHaveCount(0);
    await page.context().clearCookies();
    await signIn(page, (await customer.add("manager")).username);
    await expect(areas.getByRole("link", { name: "Work" })).toBeVisible();
    await expect(areas.getByRole("link", { name: "Monitor" })).toBeVisible();
  });

  for (const at of ["", "monitor.", "work."])
    test(`have one sign-in without a choice, also at ${at || "the plain "}address`, async ({ page, baseURL }) => {
      const site = `http://${at}localhost:${new URL(baseURL!).port}`;
      await page.goto(`${site}/`);
      await expect(page).toHaveURL(`${site}/sign-in`);
      const card = page.locator(".formside .card");
      await expect(card.getByRole("heading", { name: "Sign in to DayDesk" })).toBeVisible();
      await expect(card.getByRole("group")).toHaveCount(0);
      await expect(card).not.toContainText(/Monitor|Work/);
    });

  test("open for someone with Work alone in Work, from each address, and nothing says why", async ({
    page,
    baseURL,
  }) => {
    const person = await (await newCustomer()).add("employee", { firstName: "Bindu" });
    for (const at of ["", "monitor.", "work."]) {
      const site = `http://${at}localhost:${new URL(baseURL!).port}`;
      await page.goto(`${site}/`);
      await box(page, "Username or email").fill(person.username);
      await box(page, "Password").fill(password);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page).toHaveURL(`${site}/work-my`);
      await expect(page.locator(".toast.on")).toHaveText("Signed in as Bindu Test");
      await expect(page.getByRole("navigation", { name: "Areas" }).getByRole("link", { name: "Monitor" })).toHaveCount(
        0,
      );
    }
  });

  test("open for someone with both in the one of the address, or else in the one used last", async ({
    page,
    baseURL,
  }) => {
    const person = await (await newCustomer()).add("manager");
    const { port } = new URL(baseURL!);
    for (const [at, first] of [
      ["monitor.", "/mon-home"],
      ["work.", "/work-home"],
    ] as const) {
      await page.goto(`http://${at}localhost:${port}/sign-in`);
      await box(page, "Username or email").fill(person.username);
      await box(page, "Password").fill(password);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page).toHaveURL(`http://${at}localhost:${port}${first}`);
    }
    // The plain address belongs to neither.
    await signIn(page, person.username);
    await expect(page).toHaveURL("/mon-home");
    const areas = page.getByRole("navigation", { name: "Areas" });
    await areas.getByRole("link", { name: "Work" }).click();
    await expect(page).toHaveURL("/work-home");
    await openedLast(page, "work");
    // A page of neither changes nothing, and signing out doesn't forget it.
    await page.locator(".tree").getByRole("link", { name: "Standard reports" }).click();
    await expect(page).toHaveURL("/rep-list");
    await page.goto("/set-home");
    const back = page.locator(".tree").getByRole("link", { name: "Back to Work" });
    await expect(back).toHaveAttribute("href", "/work-home");
    await page.goto("/me-profile");
    await page.locator(".rail").getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL("/sign-in");
    await signIn(page, person.username);
    await expect(page).toHaveURL("/work-home");
    await areas.getByRole("link", { name: "Monitor" }).click();
    await expect(page).toHaveURL("/mon-home");
    await openedLast(page, "monitor");
    await page.goto("/");
    await expect(page).toHaveURL("/mon-home");
  });
});

test.describe("a forgotten password", () => {
  test("is replaced with an emailed code, which works once", async ({ page }) => {
    const person = await (await newCustomer()).add("employee");
    await page.goto("/sign-in");
    await page.getByRole("link", { name: "Forgot password?" }).click();
    await expect(page.getByRole("heading", { name: "Forgot password" })).toBeVisible();
    await box(page, "Username or email").fill(person.username);
    await page.getByRole("button", { name: "Send code" }).click();
    await expect(page.getByText(neutral)).toBeVisible();
    const code = codeIn(await newestEmailTo(person.email));

    await box(page, "Code").fill("000000");
    await box(page, "New password").fill("Another-2");
    await page.getByRole("button", { name: "Save password" }).click();
    await expect(page.getByText("Code incorrect. 2 tries left.")).toBeVisible();
    // A password that isn't good enough doesn't use up the code.
    await box(page, "Code").fill(code);
    await box(page, "New password").fill("short");
    await page.getByRole("button", { name: "Save password" }).click();
    await expect(page.getByText("Use at least 8 characters.")).toBeVisible();
    await box(page, "Code").fill(code);
    await box(page, "New password").fill("Another-2");
    await page.getByRole("button", { name: "Save password" }).click();
    await expect(page).toHaveURL(/\/sign-in/);
    await expect(page.getByText("Password changed. Sign in with the new one.")).toBeVisible();
    await signIn(page, person.username, "Another-2");
    await expect(page).toHaveURL("/work-my");

    await page.context().clearCookies();
    await page.goto("/forgot-password");
    await box(page, "Username or email").fill(person.username);
    // The page asks for a new code, but the person types the old one.
    await page.getByRole("button", { name: "Send code" }).click();
    await newestEmailTo(person.email, 2);
    await box(page, "Code").fill(code);
    await box(page, "New password").fill("Another-3");
    await page.getByRole("button", { name: "Save password" }).click();
    await expect(page.getByText("Code incorrect. 2 tries left.")).toBeVisible();
  });

  test("that the sign-in service refuses doesn't use up the code", async ({ page }) => {
    const person = await (await newCustomer()).add("employee");
    await page.goto("/forgot-password");
    await box(page, "Username or email").fill(person.username);
    await page.getByRole("button", { name: "Send code" }).click();
    const code = codeIn(await newestEmailTo(person.email));
    const save = async (wanted: string) => {
      await box(page, "Code").fill(code);
      await box(page, "New password").fill(wanted);
      await page.getByRole("button", { name: "Save password" }).click();
    };
    await save(refusedPassword);
    await expect(page.getByText(refusedWords, { exact: true })).toBeVisible();
    await save("Another-2");
    await expect(page.getByText("Password changed. Sign in with the new one.")).toBeVisible();
    // It works once all the same.
    const open = "select 1 from public.sign_in_codes where user_id = $1 and used_at is null";
    expect(await sql(open, [person.id])).toEqual([]);
  });

  test("that is refused again and again needs a new code in the end", async ({ page }) => {
    const person = await (await newCustomer()).add("employee");
    await page.goto("/forgot-password");
    await box(page, "Username or email").fill(person.username);
    await page.getByRole("button", { name: "Send code" }).click();
    const code = codeIn(await newestEmailTo(person.email));
    for (const words of [
      refusedWords,
      refusedWords,
      `${refusedWords} Your code is used up. Ask for a new one in 5 minutes.`,
    ]) {
      await box(page, "Code").fill(code);
      await box(page, "New password").fill(refusedPassword);
      const answered = page.waitForResponse((answer) => answer.request().method() === "POST");
      await page.getByRole("button", { name: "Save password" }).click();
      await answered;
      await expect(page.getByText(words, { exact: true })).toBeVisible();
    }
  });

  test("says the same for an unknown name", async ({ page }) => {
    await page.goto("/forgot-password");
    await box(page, "Username or email").fill(`nobody.${Date.now()}`);
    await page.getByRole("button", { name: "Send code" }).click();
    await expect(page.getByText(neutral)).toBeVisible();
    await box(page, "Code").fill("123456");
    await box(page, "New password").fill("Another-2");
    await page.getByRole("button", { name: "Save password" }).click();
    await expect(page.getByText("Code incorrect. 2 tries left.")).toBeVisible();
  });
});

test("an emailed code signs the person in without a password", async ({ page }) => {
  const person = await (await newCustomer()).add("employee");
  await page.goto("/sign-in");
  await page.getByRole("link", { name: "Sign in another way" }).click();
  await expect(page.getByRole("heading", { name: "Sign in another way" })).toBeVisible();
  await box(page, "Username or email").fill(person.email);
  await page.getByRole("button", { name: "Email me a code" }).click();
  const email = await newestEmailTo(person.email);
  expect(email.subject).toMatch(/^DayDesk: your sign-in code is \d{6}$/);
  expect(email.text).not.toMatch(/password/i);
  await box(page, "Code").fill(codeIn(email));
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL("/work-my");
});

test("a password that must be changed comes first, before anything else opens", async ({ page }) => {
  const person = await (await newCustomer()).add("employee", { mustChange: true });
  await signIn(page, person.username);
  await expect(page).toHaveURL(/\/change-password/);
  await page.goto("/me-profile");
  await expect(page).toHaveURL(/\/change-password/);
  await box(page, "New password").fill("Another-2");
  await box(page, "New password again").fill("Another-3");
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText("The two passwords are different.")).toBeVisible();
  await box(page, "New password").fill(password);
  await box(page, "New password again").fill(password);
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText("Choose a password you aren't using now.")).toBeVisible();
  await box(page, "New password").fill(refusedPassword);
  await box(page, "New password again").fill(refusedPassword);
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText(refusedWords, { exact: true })).toBeVisible();
  await box(page, "New password").fill("Another-2");
  await box(page, "New password again").fill("Another-2");
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page).toHaveURL("/me-profile");
  await page.goto("/change-password");
  await expect(page).toHaveURL("/work-my");
});

test("someone who has to change their password can sign out instead", async ({ page }) => {
  const person = await (await newCustomer()).add("employee", { mustChange: true });
  await signIn(page, person.username);
  await expect(page).toHaveURL(/\/change-password/);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/sign-in");
});

test("a password change that comes a day after signing in asks for the sign-in again", async ({ page }) => {
  const person = await (await newCustomer()).add("employee", { mustChange: true });
  await signIn(page, person.username);
  await expect(page).toHaveURL(/\/change-password/);
  await sql(
    `update auth.sessions set created_at = now() - interval '25 hours'
     where user_id = (select auth_user_id from public.user_logins where user_id = $1)`,
    [person.id],
  );
  await box(page, "New password").fill("Another-2");
  await box(page, "New password again").fill("Another-2");
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText("You've been signed out. Sign in again.")).toBeVisible();
  await signIn(page, person.username);
  await box(page, "New password").fill("Another-2");
  await box(page, "New password again").fill("Another-2");
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page).toHaveURL("/work-my");
});

test.describe("an invitation", () => {
  test("lets a new person choose a username and password, and opens DayDesk", async ({ page }) => {
    const customer = await newCustomer();
    const taken = await customer.add("employee");
    const person = await customer.add("super_admin", { invited: true });
    await page.goto(await invitationFor(person));
    await expect(page.getByRole("heading", { name: "Welcome to DayDesk" })).toBeVisible();
    await expect(page.getByText("You've been invited as Super Admin of Test Traders.")).toBeVisible();
    const username = box(page, "Username");
    await expect(username).toHaveValue(person.username);
    await username.fill(taken.username);
    await expect(page.getByText("That username is taken. Try another.")).toBeVisible();
    await box(page, "New password").fill("Another-2");
    await page.getByRole("button", { name: "Set password and continue" }).click();
    await expect(page.getByText("That username is taken. Try another.")).toBeVisible();
    const chosen = `new.${person.username}`.slice(0, 30);
    await username.fill(chosen);
    await expect(page.getByText("This username is free.")).toBeVisible();
    await box(page, "New password").fill(refusedPassword);
    await page.getByRole("button", { name: "Set password and continue" }).click();
    await expect(page.getByText(refusedWords, { exact: true })).toBeVisible();
    await expect(username).toHaveValue(chosen);
    await box(page, "New password").fill("Another-2");
    await page.getByRole("button", { name: "Set password and continue" }).click();
    await expect(page).toHaveURL("/mon-home");
    await page.goto("/me-profile");
    await expect(box(page, "Username")).toHaveValue(chosen);
    // The sign-in service doesn't learn the email address, so asking it directly tells nothing.
    const [login] = await sql<{ email: string }>(
      "select u.email from auth.users u join public.user_logins l on l.auth_user_id = u.id where l.user_id = $1",
      [person.id],
    );
    expect(login!.email).toMatch(/^[0-9a-f-]{36}@sign-in\.daydesk\.in$/);
  });

  test("that is 8 days old says it has expired", async ({ page }) => {
    const person = await (await newCustomer()).add("employee", { invited: true });
    const link = await invitationFor(person);
    await sql("update public.invitations set expires_at = expires_at - interval '8 days' where user_id = $1", [
      person.id,
    ]);
    await page.goto(link);
    await expect(page.getByRole("heading", { name: "This invitation has expired" })).toBeVisible();
    await expect(
      page.getByText("Invitations last 7 days. Ask your company's Super Admin or Admin to send a new one."),
    ).toBeVisible();
    await page.getByRole("link", { name: "Go to sign-in" }).click();
    await expect(page).toHaveURL("/sign-in");
  });

  test("that ends while the form is open says so too", async ({ page }) => {
    const person = await (await newCustomer()).add("employee", { invited: true });
    await page.goto(await invitationFor(person));
    await box(page, "New password").fill("Another-2");
    await sql("update public.invitations set cancelled_at = now() where user_id = $1", [person.id]);
    await page.getByRole("button", { name: "Set password and continue" }).click();
    await expect(page.getByRole("heading", { name: "This invitation has expired" })).toBeVisible();
  });
});

test("a person changes their own username", async ({ page }) => {
  const customer = await newCustomer();
  const taken = await customer.add("employee");
  const person = await customer.add("employee");
  await signIn(page, person.username);
  await page.waitForURL("/work-my");
  await page.goto("/me-profile");
  const username = box(page, "Username");
  await expect(username).toHaveValue(person.username);
  await username.fill(taken.username);
  await expect(page.getByText("This username is already used in DayDesk.")).toBeVisible();
  await page.getByRole("button", { name: "Change" }).click();
  await expect(page.getByText("This username is already used in DayDesk.")).toBeVisible();
  const chosen = `new.${person.username}`.slice(0, 30);
  await username.fill(chosen);
  await page.getByRole("button", { name: "Change" }).click();
  await expect(page.locator(".toast.on")).toHaveText("Username changed");
  await page.context().clearCookies();
  await signIn(page, chosen);
  await expect(page).toHaveURL("/work-my");
});

test("changing a username after the session has ended leads to the sign-in", async ({ page }) => {
  const person = await (await newCustomer()).add("employee");
  await signIn(page, person.username);
  await expect(page).toHaveURL("/work-my");
  await page.goto("/me-profile");
  await sql("update public.sessions set ended_at = now() where user_id = $1", [person.id]);
  await box(page, "Username").fill(`new.${person.username}`.slice(0, 30));
  await page.getByRole("button", { name: "Change" }).click();
  await expect(page.getByText("You've been signed out. Sign in again.")).toBeVisible();
});

test.describe("a preview link", () => {
  test.use({ baseURL: `http://127.0.0.1:${previewPort}` });

  test("lets in Demo Exports' people only, and has no codes or invitations", async ({ page }) => {
    const person = await (await newCustomer()).add("super_admin");
    await signIn(page, person.username);
    await expect(page.getByText(/^Sign-in details incorrect/)).toBeVisible();
    // Nothing there can check a second step, so it is left out.
    await openDemoPerson("divya.n");
    await signIn(page, "divya.n");
    await expect(page).toHaveURL("/mon-home");
    await page.goto("/me-profile");
    await expect(page.getByText("Required for your role")).toBeVisible();
    await page.goto("/two-factor/set-up");
    await expect(page.getByText("Codes aren't available on preview links.")).toBeVisible();
    await page.context().clearCookies();
    for (const address of ["/forgot-password", "/sign-in/code"]) {
      await page.goto(address);
      await expect(page.getByText("Codes aren't available on preview links.")).toBeVisible();
    }
    await page.goto("/invite/anything");
    await expect(page.getByText("Invitations aren't available on preview links.")).toBeVisible();
  });
});
