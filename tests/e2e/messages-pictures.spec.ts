import { expect, test, type Page } from "@playwright/test";
import { expectSamePicture, expectSameWords, openPrototype, openScene } from "../pictures/compare";
import { expectEasyToUse } from "./easy-to-use";
import { openAsDemoPerson } from "./people";
import { expectSame, sizes, type Size } from "./same-picture";

type Look = {
  address: string;
  /** What follows the address on the built page. */
  open?: string;
  /** Brings the prototype to what is built. */
  change: (prototype: Page) => Promise<unknown>;
  /** Takes away what the prototype never had. */
  narrow?: (page: Page) => Promise<unknown>;
  parts: Record<string, string>;
};

/** The events of the prototype. Eleven came later, and rules have theirs with M17. */
const events = [
  "security.2fa_required",
  "security.2fa_reset",
  "security.backup_code_used",
  "signin.failed_web",
  "user.invited",
  "password.reset_requested",
  "alert.raised",
  "uninstall.requested",
  "digest.daily",
  "seat.limit_reached",
  "task.assigned",
  "task.due_soon",
  "task.over_estimate",
  "timesheet.submitted",
  "timesheet.decided",
];

/** How many events there are, and how many go out on each channel, before a company changes anything. */
const sent = [25, 13, 20, 0];
const assigned = {
  "push.title": "Task assigned to you",
  "push.body": "{{task_name}}",
  "email.subject": "Task assigned to you: {{task_name}}",
  "email.body":
    "Hello {{user_name}},\n\nYou have something new to do: {{task_name}}.\n\nOpen DayDesk: {{link}}\n\nDayDesk",
  "sms.body": "Task assigned to you. Details: {{link}}",
};

const onlyThese = (page: Page) =>
  page.evaluate((keys) => {
    const rows = [...document.querySelectorAll("main tbody tr")];
    for (const row of rows) if (!keys.includes(row.querySelector(".mono")!.textContent!)) row.remove();
    for (const count of document.querySelectorAll("main .ts, main .tabs button:first-child .cnt"))
      count.textContent = `${keys.length}`;
  }, events);

const openTab = (prototype: Page, tab: string) => prototype.locator(`[data-k="tm.tab"][data-v="${tab}"]`).click();

const looks: Record<string, Look> = {
  "Template Master": {
    address: "set-templates",
    change: async (prototype) => {
      await onlyThese(prototype);
      await prototype.evaluate(() => {
        document.querySelector('main [data-v="Rules"]')!.remove();
        const note = document.querySelector("main .note")!;
        note.textContent = note.textContent!.split(". A rule")[0] + ".";
      });
    },
    narrow: onlyThese,
    parts: { title: ".page-head", tabs: "main .tabs", events: "main .stack" },
  },
  Channels: {
    address: "set-templates",
    open: "?tab=channels",
    change: async (prototype) => {
      await openTab(prototype, "ch");
      await prototype.evaluate((counts) => {
        document.querySelector("main .tabs .cnt")!.textContent = `${counts[0]}`;
        document.querySelectorAll("main .setrow .mono").forEach((count, place) => {
          count.textContent = `${counts[place]} events`;
        });
      }, sent);
    },
    parts: { title: ".page-head", tabs: "main .tabs", channels: "main .stack" },
  },
  "One message": {
    address: "tpl-task.assigned",
    change: (prototype) =>
      prototype.evaluate((wording) => {
        // An off channel stays easy to read here, and the first placeholder is the one that this event is about.
        for (const card of document.querySelectorAll(".dimmed")) card.classList.remove("dimmed");
        for (const [box, words] of Object.entries(wording)) {
          const field = document.querySelector<HTMLInputElement>(`[data-te="${box}"]`)!;
          field.value = words;
          field.dispatchEvent(new Event("input", { bubbles: true }));
        }
        const preview = document.querySelector("#te-prev")!;
        preview.innerHTML = preview.innerHTML
          .replaceAll("Meera Pillai", "Meera")
          .replaceAll("daydesk.in/a/8K2Q", "daydesk.in/mon-home");
      }, assigned),
    parts: { title: ".page-head", channels: "main .rgrid > .stack", side: "main aside" },
  },
  Notifications: {
    address: "set-notifications",
    change: (prototype) =>
      prototype.evaluate(() => {
        document.querySelectorAll("main .split > .card tbody tr").forEach((row) => row.remove());
        const about = document.querySelector(".page-head .muted")!;
        about.innerHTML = about.innerHTML.replace(
          "Background-mode people never receive any monitoring email, notification or pop-up.",
          "People in Background mode never get an email, notification or pop-up about their own monitoring.",
        );
      }),
    narrow: (page) =>
      page.evaluate(() => {
        document.querySelectorAll("main .split > .card tbody tr").forEach((row) => row.remove());
      }),
    parts: { title: ".page-head", other: "main .split > .card:last-child" },
  },
};

for (const theme of ["light", "dark"] as const)
  for (const size of ["desktop", "phone"] as Size[])
    for (const [name, look] of Object.entries(looks))
      test(`${name}, ${theme}, ${size}`, async ({ page, browser }) => {
        await page.setViewportSize(sizes[size]);
        await page.emulateMedia({ colorScheme: theme });
        const prototype = await openPrototype(browser, look.address, { theme, viewport: sizes[size] });
        await prototype.addStyleTag({ content: ".topban, #toast { display: none !important }" });
        await look.change(prototype);
        await openAsDemoPerson(page, "arjun.m", `/${look.address}${look.open ?? ""}`);
        await expectEasyToUse(page, name);
        await look.narrow?.(page);
        if (process.env.LOOK) {
          const at = `${process.env.LOOK}/${name}-${theme}-${size}`;
          await page.screenshot({ path: `${at}-ours.png` });
          await prototype.screenshot({ path: `${at}-theirs.png` });
        }
        await expectSame(page, prototype, size, look.parts);
        if (size === "phone") {
          await page.setViewportSize({ width: 360, height: 740 });
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
        }
      });

for (const theme of ["light", "dark"] as const)
  test(`Delivery log, ${theme}`, async ({ page, browser }) => {
    const prototype = await openPrototype(browser, "set-templates", { theme, viewport: sizes.desktop });
    await openTab(prototype, "log");
    await prototype.evaluate((count) => {
      document.querySelector("main .tabs .cnt")!.textContent = `${count}`;
      for (const badge of document.querySelectorAll("main .badge"))
        badge.lastChild!.textContent =
          { Delivered: "Sent", Bounced: "Failed" }[badge.textContent!] ?? badge.textContent;
    }, sent[0]);
    await openScene(page, "delivery-log", theme, sizes.desktop);
    await expectEasyToUse(page, "Delivery log");
    await expectSamePicture(page, prototype, { page: "main.content" });
    await expectSameWords(page, prototype, "main.content :is(h1, h2, th, td, .note)");
    await openScene(page, "delivery-log", theme, sizes.phone);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(sizes.phone.width);
  });
