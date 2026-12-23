import { expect, test, type Page } from "@playwright/test";
import { openPrototype } from "../pictures/compare";
import { expectEasyToUse } from "./easy-to-use";
import { openAsDemoPerson } from "./people";
import { expectSame, sizes, type Size } from "./same-picture";

type Look = {
  /** Brings the prototype to what is built: pages that come later, and made-up numbers that nobody can call. */
  change?: (prototype: Page) => Promise<unknown>;
  parts: Record<string, string>;
  /** Pop-ups to open, by the button that opens them. */
  popups?: string[];
};

const looks: Record<string, Look> = {
  "set-home": {
    change: (prototype) =>
      prototype.evaluate(() => {
        const masters = ["set-org", "set-subscription", "set-locations", "set-roles", "set-terms", "set-teams"];
        const built = [...masters, "set-security", "set-support"];
        for (const entry of document.querySelectorAll<HTMLAnchorElement>(".setitem"))
          if (!built.includes(entry.hash.slice(1))) entry.remove();
        for (const card of document.querySelectorAll(".setcard")) if (!card.querySelector(".setitem")) card.remove();
        const [company, , places, , , teams] = document.querySelectorAll(".setitem p");
        company!.textContent = "Name, Organisation ID, GSTIN, sites and handover";
        places!.textContent = "Locations and the areas inside them";
        teams!.textContent = "The manager, people and places of each team";
      }),
    parts: { title: ".page-head", cards: ".setgrid" },
  },
  "set-org": {
    change: (prototype) =>
      prototype.evaluate(() => {
        const facts = document.querySelectorAll("dd");
        facts[3]!.textContent = "32ABCDE1234F1Z5";
        facts[5]!.textContent = "+91 484 000 1100";
        document.querySelector(".setrow")!.remove();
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
};

for (const theme of ["light", "dark"] as const)
  for (const size of ["desktop", "phone"] as Size[])
    test(`Settings, ${theme}, ${size}`, async ({ page, browser }) => {
      test.setTimeout(90_000);
      await page.setViewportSize(sizes[size]);
      await page.emulateMedia({ colorScheme: theme });
      await openAsDemoPerson(page, "arjun.m", "/set-home");
      for (const [address, { change, parts, popups = [] }] of Object.entries(looks)) {
        const prototype = await openPrototype(browser, address, { theme, viewport: sizes[size] });
        await prototype.addStyleTag({ content: ".topban, #toast { display: none !important }" });
        await change?.(prototype);
        await page.goto(`/${address}`);
        await expectEasyToUse(page, address);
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
