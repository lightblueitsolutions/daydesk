import { expect, test, type Page } from "./test";
import { openPrototype } from "../pictures/compare";
import { expectEasyToUse } from "./easy-to-use";
import { openAsDemoPerson } from "./people";
import { expectSame, sizes, type Size } from "./same-picture";
import { expectSamePart } from "../pictures/compare";

type Look = {
  /** Brings the prototype to what is built: pages that come later, and made-up numbers that nobody can call. */
  change?: (prototype: Page, page: Page) => Promise<unknown>;
  /** Takes away what other tests did in the same company meanwhile, which the prototype can't have. */
  tidy?: (page: Page) => Promise<unknown>;
  parts: Record<string, string>;
  /** Pop-ups to open, by the button that opens them. */
  popups?: string[];
};

const looks: Record<string, Look> = {
  "set-home": {
    change: (prototype) =>
      prototype.evaluate(() => {
        const built = [
          "set-org",
          "set-subscription",
          "set-locations",
          "set-roles",
          "set-terms",
          "set-teams",
          "set-security",
          "set-support",
          "set-users",
          "set-audit",
          "mon-capture",
          "mon-shifts",
          "mon-profiles",
          "set-company",
          "work-fields",
          "set-templates",
          "set-notifications",
          "set-retention",
          "set-mcp",
          "set-checklist",
          "set-import",
        ];
        for (const entry of document.querySelectorAll<HTMLAnchorElement>(".setitem"))
          if (!built.includes(entry.hash.slice(1))) entry.remove();
        for (const card of document.querySelectorAll(".setcard")) if (!card.querySelector(".setitem")) card.remove();
        const about = (page: string) => document.querySelector(`.setitem[href="#${page}"] p`);
        const [company, places, capture, fields] = ["set-org", "set-locations", "mon-capture", "work-fields"].map(
          about,
        );
        about("set-company")!.textContent = "Idle, rounding, manager reach, task timers and check, capture switches";
        company!.textContent = "Name, Organisation ID, GSTIN, sites and handover";
        places!.textContent = "Locations and the areas inside them";
        capture!.textContent = "How often screenshots are taken, at 4 levels";
        fields!.textContent = "Custom fields, neutral task types, skills";
      }),
    parts: { title: ".page-head", cards: ".setgrid", menu: ".m-list" },
  },
  "set-org": {
    change: (prototype) =>
      prototype.evaluate(() => {
        const facts = document.querySelectorAll("dd");
        facts[3]!.textContent = "32ABCDE1234F1Z5";
        facts[5]!.textContent = "+91 484 000 1100";
      }),
    parts: { title: ".page-head", panels: "main .grid" },
    popups: ["Edit"],
  },
  "set-locations": {
    change: (prototype) =>
      prototype.evaluate(() => {
        const about = document.querySelector(".page-head .muted")!;
        about.textContent = about.textContent!.replace(" (the customer can rename both words)", "");
      }),
    parts: { title: ".page-head", heading: "main .card .ch" },
    popups: ["Add location", "Add area", "Edit", "Delete", "Rename"],
  },
  "set-teams": { parts: { title: ".page-head", heading: "main .card .ch" }, popups: ["New team", "Edit"] },
  "set-terms": { parts: { title: ".page-head", heading: "main .card .ch", buttons: "main .btn.pri" } },
  "set-roles": {
    parts: { title: ".page-head", roles: "main .stack > .row", heading: "main .card .ch" },
    popups: ["New role (copy of…)", "Rename", "Delete"],
  },
  "set-users": {
    parts: { title: ".page-head", filters: "main .stack > .row", heading: "main .card .ch" },
    popups: ["Add a user", "Edit"],
  },
  "set-checklist": {
    change: (prototype) =>
      prototype.evaluate(() => {
        // Demo Exports has its lists.
        document.querySelector<HTMLElement>('[data-act="ck"][data-k="profile"]')!.click();
      }),
    parts: { title: ".page-head", steps: "main .card" },
  },
  "set-audit": {
    change: (prototype) =>
      prototype.evaluate(() => {
        for (const when of document.querySelectorAll("main td .mono"))
          when.textContent = when.textContent!.replace(/^(\d\d \w+) /, "$1 2026, ");
      }),
    // The audit trail keeps everything, so a download made by the reports tests can't be deleted after them.
    tidy: (page) =>
      page.locator("main tbody tr", { hasText: "Report downloaded" }).evaluateAll((all) => {
        for (const row of all) row.remove();
      }),
    parts: { title: ".page-head", filters: "main .stack > .row", entries: "main .card" },
  },
  // Team lists stand in the order of the alphabet, and names apart from their groups.
  "mon-profiles": {
    change: (prototype) =>
      prototype.evaluate(() => {
        const [, creative, accounts] = document.querySelectorAll("main .tabs button");
        creative!.before(accounts!);
        // Profiles for chosen people, adding by hand and templates came later, at the owner's wish.
        const about = document.querySelector(".page-head .muted")!;
        about.textContent =
          "App and website groups marked productive, unproductive or neutral, for the whole company, for a team or for chosen people. A person's own profile beats their team's list, and a team's list beats the company list. App in no group = neutral.";
        const plus = document.querySelector(".page-head .btn.pri")!;
        const button = (words: string, icon: boolean, small: boolean) => {
          const made = plus.cloneNode(true) as HTMLElement;
          made.classList.remove("pri");
          made.classList.toggle("sm", small);
          made.querySelector("span")!.textContent = words;
          if (!icon) made.querySelector("svg")!.remove();
          return made;
        };
        plus.before(button("New profile", true, false));
        document
          .querySelector("main .card .ch")!
          .append(button("Use a template", false, true), button("Add app or website", true, true));
        for (const last of document.querySelectorAll("main tbody td:last-child"))
          last.append(button("Remove", false, true));
      }),
    parts: { title: ".page-head", tabs: "main .tabs", heading: "main .card .ch", heads: "main thead" },
    popups: ["Import", "New profile", "New team list", "Use a template", "Add app or website"],
  },
  "set-company": {
    change: (prototype) =>
      prototype.evaluate(() => {
        const [, , , capture] = document.querySelectorAll("main .grid > .card");
        capture!.querySelector(".tag")?.remove();
      }),
    parts: { title: ".page-head", panels: "main .grid" },
  },
  // The size and the names are those of a real export: each report has its own file, and the lists are there too.
  "set-export": {
    change: async (prototype, page) => {
      await expect(page.locator("main dd").first()).toContainText("part");
      const real = await page.locator("main dd, main pre").allTextContents();
      await prototype.evaluate((texts) => {
        document.querySelectorAll("main dd, main pre").forEach((place, at) => (place.textContent = texts[at]!));
      }, real);
    },
    parts: { title: ".page-head", panels: "main .split" },
  },
  // The live address, with a button to copy it, and how things stand in the test's company.
  "set-mcp": {
    change: async (prototype, page) => {
      const facts = await page.locator("main dd").evaluateAll((all) => all.map((one) => one.innerHTML));
      const allowed = await page
        .locator("main .setrow input")
        .evaluateAll((all) => all.map((one) => (one as HTMLInputElement).checked));
      await prototype.evaluate(
        ({ facts, allowed }) => {
          const [server, , people] = document.querySelectorAll("main dd");
          server!.className = "";
          server!.innerHTML = facts[0]!;
          people!.innerHTML = facts[2]!;
          const roles = document.querySelectorAll<HTMLInputElement>("main .setrow input");
          roles.forEach((box, at) => (box.checked = allowed[at]!));
          roles[0]!.disabled = true;
          roles[0]!.closest(".setrow")!.querySelector(".tx span")!.textContent = "Always on for this role";
        },
        { facts, allowed },
      );
    },
    parts: { title: ".page-head", panels: "main .grid" },
  },
  "set-retention": {
    parts: { title: ".page-head", heading: "main .card .ch", kinds: "main .card" },
  },
  // A pop-up's look is the same everywhere. The example names nobody, and a setting can be taken away.
  // Teams stand in the order of the alphabet, each with its buttons. The daily total and the Change button are new, and
  // each location has a learned window.
  "mon-shifts": {
    change: (prototype) =>
      prototype.evaluate(() => {
        const policy = document.querySelectorAll("main .card")[1]!;
        const rows = policy.querySelectorAll(".setrow");
        const copy = (from: Element, title: string, detail: string, value: string) => {
          const made = from.cloneNode(true) as Element;
          made.querySelector("b")!.textContent = title;
          made.querySelector(".tx span")!.textContent = detail;
          made.querySelector(".mono")!.textContent = value;
          return made;
        };
        rows[1]!.after(copy(rows[1]!, "Breaks in a day", "All together, with 15 minutes of grace", "60 min"));
        for (const place of ["Warehouse", "Port Office", "Mumbai Branch"])
          policy
            .querySelector(".setrow:last-child")!
            .after(
              copy(rows[3]!, `Learned lunch window · ${place}`, "From the last 30 days of away time", "13:05–13:50"),
            );
        policy.querySelector(".ch")!.insertAdjacentHTML("beforeend", '<button class="btn sm">Change</button>');
      }),
    parts: { title: ".page-head", heading: "main .card .ch", policy: "main .grid > .card >> nth=1" },
    popups: ["Add a shift", "Edit", "Change"],
  },
  "mon-capture": {
    change: (prototype) =>
      prototype.evaluate(() => {
        const about = document.querySelector(".page-head .muted")!;
        about.textContent = about.textContent!.replace("Location", "location");
        document.querySelector("main .stack .ban.info span")!.textContent =
          "Example: a person's own setting comes before the one of the device, their role, their location and the company default.";
        document.querySelector("main .setrow .tag")?.remove();
      }),
    parts: {
      title: ".page-head",
      example: "main .ban.info",
      heading: "main .card .ch",
      switches: "main .stack > .card:last-child",
    },
    popups: ["Add an override", "Edit", "Remove"],
  },
};

for (const theme of ["light", "dark"] as const)
  for (const size of ["desktop", "phone"] as Size[])
    test(`Settings, ${theme}, ${size}`, async ({ page, browser }) => {
      test.setTimeout(90_000);
      await page.setViewportSize(sizes[size]);
      await page.emulateMedia({ colorScheme: theme });
      await openAsDemoPerson(page, "arjun.m", "/set-home");
      for (const [address, { change, tidy, parts, popups = [] }] of Object.entries(looks)) {
        const prototype = await openPrototype(browser, address, { theme, viewport: sizes[size] });
        await prototype.addStyleTag({ content: ".topban, #toast { display: none !important }" });
        await page.goto(`/${address}`);
        // The grey blocks can still stand there when the page has loaded: React swaps them for the content a moment later.
        await expect(page.locator("main .sk")).toHaveCount(0);
        await expectEasyToUse(page, address);
        await tidy?.(page);
        await change?.(prototype, page);
        await expectSame(page, prototype, size, parts);
        for (const popup of popups) {
          await page.locator("main").getByRole("button", { name: popup, exact: true }).first().click();
          await expect(page.getByRole("dialog")).toBeVisible();
          await expectEasyToUse(page, `${address}, ${popup}`);
          await page.keyboard.press("Escape");
          await expect(page.getByRole("dialog")).toHaveCount(0);
        }
        await prototype.context().close();
      }
    });

for (const theme of ["light", "dark"] as const)
  test(`The form of a person, ${theme}`, async ({ page, browser }) => {
    test.setTimeout(60_000);
    // High enough for the whole form.
    const viewport = { width: 1280, height: 1100 };
    await page.setViewportSize(viewport);
    await page.emulateMedia({ colorScheme: theme });
    await openAsDemoPerson(page, "arjun.m", "/set-users");
    const prototype = await openPrototype(browser, "set-users", { theme, viewport });
    await prototype.locator('[data-act="user-edit"][data-id="40128375"]').click();
    await page
      .locator("main tbody tr")
      .filter({ hasText: "Rahul Varma" })
      .getByRole("button", { name: "Edit" })
      .click();
    await expect(page.locator(".scope")).toContainText("Applies to 4 people on 4 devices");
    // Made-up numbers that nobody can call, and what comes with later milestones.
    await prototype.locator('[name="phone"]').fill("");
    await prototype.evaluate(() => {
      const box = document.querySelector<HTMLInputElement>('[name="priv"]')!;
      box.parentElement!.lastChild!.textContent = " Private time allowed (Interactive only)";
      const teams = document.querySelector('[name^="t_"]')!.closest(".scopebox")!;
      teams.append(...[...teams.children].sort((a, b) => a.textContent!.localeCompare(b.textContent!)));
    });
    for (const row of [0, 1, 2, 3, 4])
      await expectSamePart(page, prototype, `row ${row + 1}`, `.ov .grid >> nth=${row}`);
    await expectSamePart(page, prototype, "scope picker", ".scope");
    await page.locator(".scope").getByRole("button", { name: "Add" }).first().click();
    await prototype.locator('[data-act="sc-open"][data-row="inc"]').click();
    await expectSamePart(page, prototype, "scope picker, open", ".scope");
    await prototype.context().close();
  });
