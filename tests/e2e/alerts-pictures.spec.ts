import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectSamePicture, expectSameWords, openPrototype, openScene, type Theme } from "../pictures/compare";
import { demoAlertLines, demoAlertRules, demoAlerts, demoDisputes, demoMyAlerts } from "@/app/fixtures/alerts";
import { alertName, alertText, firesWhen, nameOf, signOf } from "@/modules/alerts/alerts";
import { productWords } from "@/modules/words/words";
import { expectEasyToUse } from "./easy-to-use";
import { expectSame, sizes, type Size } from "./same-picture";

const karthik = "40128634";
const themes = ["light", "dark"] as const;

/** The prototype with the alerts of the types that exist and the facts that DayDesk keeps, in the order of time. */
async function prototypeOf(browser: Browser, address: string, theme: Theme, size: Size, more: object = {}) {
  const prototype = await openPrototype(browser, address, { theme, viewport: sizes[size], ...more });
  const lines = [demoMyAlerts[0]!, ...demoAlertLines].map((one) => ({
    was: one.type,
    type: nameOf(one, productWords),
    detail: alertText(one, productWords),
    sev: signOf(one.type).kind,
    del: "delivery" in one ? one.delivery : "digest",
    who: one.who,
    pc: one.pc,
    state: one.state === "disputed" ? "Disputed" : "New",
    at: `${new Date(one.at).getUTCDate()} Dec ${one.at.slice(11, 16)}`,
  }));
  const rules = demoAlertRules.rules.map((rule) => ({
    type: alertName(rule.type, productWords, rule.limit),
    rule: firesWhen(rule, demoAlertRules.private_limit, productWords),
  }));
  await prototype.addStyleTag({ content: "#toast { display: none !important }" });
  await prototype.evaluate(
    ({ lines, rules, dispute }) => {
      type Made = Record<string, unknown> & { id: string; type: string; who?: string | null };
      // The prototype's own data, which its pages read each time.
      const { D, rerender } = (0, eval)("({ D, rerender })") as {
        D: {
          alerts: Made[];
          disputes: (Record<string, unknown> & { alert: string })[];
          alertRules: { type: string; rule: string }[];
          people: { id: string; name: string }[];
        };
        rerender: () => void;
      };
      D.alerts = lines.map((line, place) => ({
        ...line,
        id: `${place}`,
        who: D.people.find(({ name }) => name === line.who)?.id ?? null,
        notes: [],
      }));
      D.disputes[0]!.alert = "0";
      D.disputes[0]!.text = dispute;
      D.alertRules = D.alertRules.filter(({ type }) => type !== "Possible other user");
      D.alertRules.forEach((rule, place) => Object.assign(rule, rules[place]));
      rerender();
    },
    { lines, rules, dispute: demoDisputes.disputes[0]!.comment },
  );
  return prototype;
}

async function look(page: Page, prototype: Page, name: string) {
  if (!process.env.LOOK) return;
  await page.screenshot({ path: `${process.env.LOOK}/${name}-ours.png` });
  await prototype.screenshot({ path: `${process.env.LOOK}/${name}-theirs.png` });
}

const looks = {
  alerts: { address: "mon-alerts", scene: "alerts" },
  "Alerts, silenced": {
    address: "mon-alerts",
    scene: "alerts-silenced",
    change: (prototype: Page) => prototype.getByRole("button", { name: /^Silence alerts/ }).click(),
  },
  Disputes: {
    address: "mon-alerts",
    scene: "alerts-disputes",
    change: (prototype: Page) => prototype.locator('[data-v="Disputes"]').click(),
  },
  "My alerts": { address: "me-alerts", scene: "my-alerts", person: karthik },
  "Alert Rules": { address: "mon-alertrules", scene: "alert-rules" },
} satisfies Record<
  string,
  { address: string; scene: string; person?: string; change?: (prototype: Page) => Promise<unknown> }
>;

for (const theme of themes)
  for (const size of ["desktop", "phone"] as const)
    for (const [name, one] of Object.entries(looks))
      test(`${name}, ${theme}, ${size}`, async ({ page, browser }) => {
        const prototype = await prototypeOf(
          browser,
          one.address,
          theme,
          size,
          "person" in one ? { person: one.person } : {},
        );
        if ("change" in one) await one.change(prototype);
        await openScene(page, one.scene, theme, sizes[size]);
        await expectEasyToUse(page, name);
        await look(page, prototype, `${name}-${theme}-${size}`);
        await expectSame(page, prototype, size, { page: "main.content" });
        // On a phone the prototype squeezes some words to nothing.
        if (size === "desktop")
          await expectSameWords(
            page,
            prototype,
            "main.content :is(h1, h2, .page-head p, th:not(:last-child), td, .bd, .ts, .tabs button)",
          );
      });

for (const theme of themes)
  test(`One alert, ${theme}`, async ({ page, browser }) => {
    const prototype = await prototypeOf(browser, "mon-alerts", theme, "desktop");
    await prototype.evaluate(() => {
      const { D } = (0, eval)("({ D })") as { D: { alerts: { type: string; notes: object[] }[] } };
      D.alerts.find(({ type }) => type === "Tampering")!.notes = [
        { by: "Arjun Menon", at: "22 Dec 11:40", t: "Asked the branch manager" },
      ];
    });
    await prototype.getByText("Tampering").click();
    // A running number would make the PCs wait for each other (decision log, M16).
    await prototype.evaluate(() => {
      const moment = document.querySelector(".drawer .ts")!;
      moment.textContent = moment.textContent!.split(" · ")[1]!;
    });
    await openScene(page, "alerts-one", theme, sizes.desktop);
    await expectEasyToUse(page, "One alert");
    await look(page, prototype, `One alert-${theme}`);
    await expectSamePicture(page, prototype, { panel: ".drawer.on" });
    await expectSameWords(page, prototype, ".drawer.on :is(.dh b, p, dt, dd, .btn, .tag, .badge)");
  });

test("popups have the prototype's words", async ({ page, browser }) => {
  const prototype = await prototypeOf(browser, "me-alerts", "light", "desktop", { person: karthik });
  await openScene(page, "my-alerts", "light", sizes.desktop);
  for (const one of [prototype, page]) await one.getByRole("button", { name: "Dispute", exact: true }).click();
  await expectSameWords(page, prototype, ":is(dialog, .ov.on) :is(.bh b, label, .btn:not(.icon))");
});

test("on a phone nothing is cut off, and every state has its words", async ({ page }) => {
  for (const [scene, words] of [
    ["alerts-disputes-odd", "DS-105"],
    ["alerts-empty", "No alerts. Alert rules decide what raises one."],
    ["alerts-none-here", "No alerts here."],
    ["alerts-loading", "Loading…"],
    ["alerts-one", "Joseph Antony is in Background mode, so they never see this alert and cannot dispute it."],
    ["alerts-one-pc", "PC only (Shared PC or unmatched account)"],
    ["alerts-one-disputed", "Karthik Iyer says that this alert is wrong."],
    ["alerts-one-resolved", "Vikram Rao"],
    ["alerts-one-read", "You can see alerts but not change them."],
    ["my-alerts-odd", "It was a training video"],
    ["my-alerts-empty", "No alerts for you."],
    ["alert-rules-read", "Off"],
  ] as const) {
    await openScene(page, scene, "light", { width: 360, height: 740 });
    await expect(page.getByText(words).first(), scene).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), scene).toBe(360);
    await expectEasyToUse(page, scene);
  }
  await openScene(page, "alerts-one-disputed", "light", sizes.desktop);
  await expect(page.getByRole("button", { name: "Mark resolved" })).toHaveCount(0);
  expect(demoAlerts.may_decide).toBe(true);
});
