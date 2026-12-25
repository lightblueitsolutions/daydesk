import { expect, test, type Page } from "./test";
import { expectSameWords, openPrototype, openScene } from "../pictures/compare";
import { demoRules } from "@/app/fixtures/rules";
import { sentence } from "@/modules/rules/rules";
import { productWords } from "@/modules/words/words";
import { expectEasyToUse } from "./easy-to-use";
import { expectSame, sizes, type Size } from "./same-picture";

const says = demoRules.rules.map((rule) => sentence(rule, productWords));

/** Our sentences, which follow the order of the page and say what is left out between two commas. */
const ourSentences = (prototype: Page) =>
  prototype.evaluate((says) => {
    document.querySelectorAll("main tbody tr").forEach((row, place) => {
      row.querySelector(".small.muted")!.textContent = says[place]!;
      // It never fired, as the one above it.
      const last = row.lastElementChild!;
      if (last.textContent === "—") last.firstElementChild!.textContent = "Never";
    });
    // A company's own device can have private accounts too (docs/decision-log.md, 25 December 2026).
    for (const note of document.querySelectorAll("main .note"))
      note.textContent = note.textContent!.replace(
        /Employee-owned \w+:/,
        "Devices with private accounts, such as Employee-owned ones:",
      );
  }, says);

/** The numbers come from the server, which a scene doesn't have. */
const sameNumbers = (page: Page, prototype: Page) =>
  Promise.all(
    [page, prototype].map((one) =>
      one.evaluate(() => {
        document.querySelectorAll("#rsum dd").forEach((fact, place) => {
          fact.className = "mono";
          fact.textContent = `${place}`;
        });
        for (const warning of document.querySelectorAll("#rsum .ban")) warning.remove();
        document.querySelector(".sc-res b")!.textContent = "Applies to 14 people on 14 devices";
        const mark = document.querySelector(".sc-res .mk")!;
        mark.className = "mk success";
      }),
    ),
  );

type Look = { address: string; scene: string; place?: number };
const looks: Record<string, Look> = {
  Rules: { address: "mon-rules", scene: "rules" },
  "A rule about a site": { address: "rule-RL-01", scene: "rule-one", place: 0 },
  "A rule about a word": { address: "rule-RL-02", scene: "rule-word", place: 1 },
  "A rule about hours": { address: "rule-RL-03", scene: "rule-hours", place: 2 },
  "A rule about USB drives": { address: "rule-RL-04", scene: "rule-usb", place: 3 },
  "A new rule": { address: "rule-new", scene: "rule-new" },
  "The message of a rule": { address: "tpl-rule.RL-01", scene: "rule-message" },
};

for (const theme of ["light", "dark"] as const)
  for (const size of ["desktop", "phone"] as Size[])
    for (const [name, { address, scene, place }] of Object.entries(looks))
      test(`${name}, ${theme}, ${size}`, async ({ page, browser }) => {
        const prototype = await openPrototype(browser, address, { theme, viewport: sizes[size] });
        await prototype.addStyleTag({ content: "#toast { display: none !important }" });
        await openScene(page, scene, theme, sizes[size]);
        await expectEasyToUse(page, name);
        if (address === "mon-rules") await ourSentences(prototype);
        if (address.startsWith("rule-")) {
          await sameNumbers(page, prototype);
          // What is ticked can be taken away, so it stays readable, also when it can't be done now.
          await prototype.evaluate(() => {
            for (const row of document.querySelectorAll(".ract.on.dis")) row.classList.remove("dis");
          });
          if (place !== undefined)
            await prototype.evaluate((says) => (document.querySelector(".rsent")!.textContent = says), says[place]!);
        }
        if (address.startsWith("tpl-"))
          await prototype.evaluate(() => {
            // An unused message stays easy to read here. An email greets whoever reads it, not always the manager.
            for (const card of document.querySelectorAll(".dimmed")) card.classList.remove("dimmed");
            const letter = document.querySelector<HTMLTextAreaElement>('[data-te="email.body"]')!;
            letter.value = letter.value.replace("{{manager_name}}", "{{user_name}}");
            letter.dispatchEvent(new Event("input", { bubbles: true }));
            const last = [...document.querySelectorAll("aside .chip")].at(-1)!;
            const more = last.cloneNode() as Element;
            more.textContent = "{{user_name}}";
            last.after(more);
            const preview = document.querySelector("#te-prev")!;
            preview.innerHTML = preview.innerHTML
              .replaceAll("Meera Pillai", "Meera")
              .replaceAll("daydesk.in/a/8K2Q", "daydesk.in/mon-home");
          });
        if (process.env.LOOK) {
          const at = `${process.env.LOOK}/${name}-${theme}-${size}`;
          await page.screenshot({ path: `${at}-ours.png`, fullPage: true });
          await prototype.screenshot({ path: `${at}-theirs.png`, fullPage: true });
        }
        await expectSame(page, prototype, size, { page: "main.content" });
        if (size === "desktop")
          await expectSameWords(
            page,
            prototype,
            "main.content :is(h1, h2, .page-head p, th, .rnum, .tcard, .fld label, .ract b, .seg button)",
          );
      });

test("on a phone nothing is cut off, and every state has its words", async ({ page }) => {
  for (const [scene, words] of [
    ["rules-empty", "No rules yet. Rules warn, block, capture or notify when something happens on a device."],
    ["rules-loading", "Loading…"],
    ["rules-error", "Try again"],
    ["rules-odd", "DEV-012, DEV-013, DEV-014 and 9 more are offline"],
    ["rule-full", "Clipboard logging is off for the company"],
    ["rule-new", "Pick a type first."],
    ["rule-profile", "Devices send what was used every few minutes"],
    ["rule-profile-read", /the profile "Averyveryverylongnamethatneverbreaks/],
    ["rule-trial", "On trial: what it would have stopped in the last 7 days"],
    ["rule-blocks", "DEV-003"],
    ["rule-read", "You can view this rule. Only roles with edit rights on Rules can change it."],
    ["rule-message", "Used by this rule"],
  ] as const) {
    await openScene(page, scene, "light", { width: 360, height: 740 });
    await expect(page.getByText(words).first(), scene).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), scene).toBe(360);
    await expectEasyToUse(page, scene);
  }
  await openScene(page, "rule-read", "light", sizes.desktop);
  await expect(page.getByRole("button", { name: /Save|Delete/ })).toHaveCount(0);
  await expect(page.getByLabel("Rule name")).toBeDisabled();
});
