import { expect, test, type Browser } from "./test";
import { expectSamePicture, expectSameWords, openPrototype, openScene, type Theme } from "../pictures/compare";
import { demoDevice } from "@/app/fixtures/devices";
import { deviceWords, formWords } from "@/modules/devices/device";
import { expectEasyToUse } from "./easy-to-use";
import { menuParts } from "./menu";

// Tall enough for the four locations and the whole menu.
const desktop = { width: 1280, height: 1800 };
const phone = { width: 360, height: 740 };

const newPanels = ["Who used this device", "This device joined before", "Network connections"];
const numbers = Array.from({ length: 30 }, (_, place) => `DEV-${String(place + 1).padStart(3, "0")}`);
const prototypeLacks = {
  today: "22 Dec",
  devices: Object.fromEntries(
    numbers.map((number) => {
      const { deviceNumber, hardware, ownership } = demoDevice(number);
      return [
        number,
        {
          device: deviceNumber && deviceWords(deviceNumber),
          uuid: ownership !== "employee" && hardware?.uuid,
          form: ownership !== "employee" && hardware?.form && formWords[hardware.form],
        },
      ];
    }),
  ),
};

/**
 * The prototype without what later milestones add: the offline store and the promise to
 * keep 7 days on the device (M6). A device that isn't set up, or that is the employee's own, tells nothing of its network. A device that isn't set up has no use, owner or person yet. With what
 * the prototype doesn't have: the monitoring notice, which 06-build-plan.md M2 asks for, and Cancel key (04-architecture.md 3.1). Its Screenshots line contradicts
 * its own Capture Settings page, which is right.
 * And with what was asked for after the prototype: a device ID and the UUID beside the hardware, the day in Last seen, when a device joined, and its type.
 * The panel of its connections became fuller, and who used the device is new: `newPanels` are compared with nothing.
 */
async function openPrototypePage(browser: Browser, address: string, options: { theme: Theme; state?: string }) {
  const page = await openPrototype(browser, address, { ...options, viewport: desktop });
  await page.evaluate(({ devices, today }) => {
    const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
    const isList = location.hash === "#mon-pcs";
    const line = document.querySelector(".page-head .muted");
    // Without its data, the page can't say how many seats are used either.
    const failed = document.querySelector(".ban.danger");
    if (failed && line) line.textContent = "Every device, one panel per location.";
    for (const button of all(".page-head .btn, .stack .ban .btn, .empty .btn"))
      if (isList && (failed ? button.closest(".page-head") : !/^(Request|Download)/.test(button.textContent!)))
        button.remove();

    const edit = all(".page-head .btn").find((button) => /set-up/.test(button.textContent!));
    if (edit) {
      const cancel = document.createElement("button");
      cancel.className = "btn";
      cancel.innerHTML = `<svg width="16" height="16"></svg><span>Cancel key</span>`;
      edit.before(cancel);
    }

    const facts = new Map(all(".kv dt").map((name) => [name.textContent!, name]));
    const set = (name: string, value: string) => (facts.get(name)!.nextElementSibling!.innerHTML = value);
    const shots = facts.get("Screenshots")?.nextElementSibling;
    const place = facts.get("Location")?.nextElementSibling?.textContent;
    if (shots?.textContent === "10 min (company default)")
      shots.textContent = place === "Mumbai Branch" ? "10 min, blurred (Mumbai Branch)" : "5 min (company default)";
    if (shots && facts.get("Used by")!.nextElementSibling!.textContent === "Several people")
      shots.textContent = "Per account";
    if (shots && place === "Warehouse") shots.textContent = "15 min (Warehouse)";
    const mode = facts.get("Mode");
    if (mode) {
      const each = facts.get("Used by")!.nextElementSibling!.textContent === "Several people";
      const waiting = /Waiting|Unassigned/.test(document.querySelector(".stack > .ban")?.textContent ?? "");
      const notice = document.createElement("dt");
      notice.textContent = "Notice";
      const value = document.createElement("dd");
      value.textContent = each ? "Per account" : waiting ? "—" : "Not confirmed yet";
      mode.nextElementSibling!.after(notice, value);
    }
    // Which accounts are monitored is a question of its own, for every device (docs/decision-log.md, 25 December 2026).
    const chosen = facts.get("Work accounts");
    const names = chosen?.nextElementSibling;
    const monitored = names?.innerHTML ?? (location.hash === "#pc-DEV-028" ? "—" : "All, also new ones");
    facts
      .get("Ownership")
      ?.nextElementSibling!.insertAdjacentHTML(
        "afterend",
        `<dt>Monitored accounts</dt><dd class="${names ? "mono" : ""}">${monitored}</dd>`,
      );
    names?.remove();
    chosen?.remove();
    const fact = (before: string, name: string, value: string, mono = false) => {
      const place = facts.get(before);
      place?.insertAdjacentHTML("beforebegin", `<dt>${name}</dt><dd class="${mono ? "mono" : ""}">${value}</dd>`);
    };
    const number = location.hash.slice("#pc-".length);
    const { device, uuid, form } = devices[number] ?? {};
    const half = (words: string) => `<span style="white-space:nowrap">${words}</span>`;
    const later =
      '<span class="subtle" style="font-family:var(--font-sans)">Given once this device is set up and in contact</span>';
    const id = device ? `${half(device.slice(0, 9))} ${half(device.slice(10))}` : later;
    const ourId = `<dt>Device ID</dt><dd class="mono">${id}</dd>`;
    const hardware = all(".card").find((panel) => /^Hardware inventory/.test(panel.textContent!.trim()));
    const listed = hardware?.querySelector(".kv");
    if (uuid) listed!.insertAdjacentHTML("afterbegin", `<dt>Computer's UUID</dt><dd class="mono">${uuid}</dd>`);
    // The prototype calls the name that Windows has "Device name". That is what DEV-003 is called now.
    const inWindows = facts.get("Device name");
    if (inWindows) inWindows.textContent = "Windows name";
    const name = `<dt>Device name</dt><dd class="mono">${number}</dd>`;
    if (listed) listed.insertAdjacentHTML("afterbegin", name + ourId);
    fact("Screenshots", "Joined", "02 Nov 2026, 10:12", true);
    const kind = (more = "") => `<dt>Device type</dt><dd>Computer</dd>${more}`;
    const described = "<dt>Description</dt><dd>—</dd>";
    const system = facts.get("Windows");
    if (system) system.textContent = "Operating system";
    if (form)
      facts
        .get("Make, model")!
        .insertAdjacentHTML("beforebegin", described + kind(`<dt>Desktop or laptop</dt><dd>${form}</dd>`));
    else if (listed && system) {
      listed.querySelectorAll("dd")[1]!.insertAdjacentHTML("afterend", described);
      system.insertAdjacentHTML("beforebegin", kind());
    }
    const details = document.createElement("button");
    details.className = "btn sm";
    details.innerHTML = "<span>Edit details</span>";
    if (edit) hardware?.querySelector(".ch")?.append(details);
    for (const name of location.hash === "#pc-DEV-028" ? ["Screenshots"] : []) {
      facts.get(name)?.nextElementSibling?.remove();
      facts.get(name)?.remove();
    }
    const lastSeen = facts.get("Last seen")?.nextElementSibling;
    if (lastSeen && /^\d\d:\d\d$/.test(lastSeen.textContent!))
      lastSeen.textContent = `${today} ${lastSeen.textContent}`;
    for (const row of isList ? all(".t tbody tr") : []) {
      const cell = (name: string) => row.querySelector(`[data-l="${name}"]`)!;
      const lines = (first: string, second: string) =>
        `<div style="padding-block:4px"><span class="mono">${first}</span><div class="small muted"><span class="mono">${second}</span></div></div>`;
      const seen = cell("Last seen").textContent!.split(" ");
      cell("Last seen").innerHTML = lines(seen.slice(0, -1).join(" ") || today, seen.at(-1)!);
    }

    const [network, recent] = all(".stack > .grid.g2 > .card");
    const says = (panel: HTMLElement, words: string) =>
      (panel.querySelector(".scroll, table, .empty")!.outerHTML = `<div class="empty">${words}</div>`);
    network?.closest(".grid")!.replaceWith(recent!);
    if (recent?.querySelector(".empty")) says(recent, "Nothing captured yet.");
    for (const cell of recent?.querySelectorAll("td") ?? [])
      cell.innerHTML = cell.innerHTML.replace("1 failed Windows sign-ins", "1 failed Windows sign-in");
    if (/Offline/.test(document.querySelector(".page-head .badge")?.textContent ?? ""))
      set("Signed in now", facts.get("Signed in now")!.nextElementSibling!.innerHTML.replace(/^[^<]*/, "— "));
    if (location.hash === "#pc-DEV-028") {
      line?.remove();
      for (const name of ["Used by", "Ownership", "Mode"]) set(name, "—");
      set("Area", "Front Desk");
    }

    // A column of buttons has a name that is only read aloud.
    for (const head of all("th:empty")) head.innerHTML = '<span class="sr">Actions</span>';
    for (const badge of all(".badge")) badge.innerHTML = badge.innerHTML.replace("Unmatched", "Not matched");
    for (const note of all(".note"))
      note.textContent = note
        .textContent!.replace("Unmatched", "Not matched")
        .replace("are ignored silently", "are ignored")
        .replace(/ Which features can be limited.*/, "");
    for (const row of all(".cb > .scroll tr, .cb > table tr")) {
      if (!/Windows account/.test(row.closest("table")!.textContent!)) break;
      const now = row.children[3]!;
      const notice = now.cloneNode() as HTMLElement;
      notice.textContent = now.tagName === "TH" ? "Notice" : "Not confirmed yet";
      notice.dataset.l = "Notice";
      now.after(notice);
    }

    for (const row of all(".t tbody tr")) {
      const cell = (name: string) => row.querySelector(`[data-l="${name}"]`)!;
      if (cell("Who")?.textContent === "Unassigned") cell("Used by").textContent = cell("Ownership").textContent = "—";
    }
    // 03-screens.md has the sentence without "Retry.", which the button beside it says.
    for (const words of all(".ban.danger b")) words.textContent = words.textContent!.replace(" Retry.", "");
    for (const words of all(".stack > .ban > span"))
      if (words.textContent?.startsWith("Offline"))
        words.textContent = words.textContent.replace(" (up to 7 days kept on the device, encrypted)", "");
  }, prototypeLacks);
  return page;
}

for (const theme of ["light", "dark"] as const) {
  test.describe(`${theme} view matches the prototype`, () => {
    test("All Devices", async ({ page, browser }) => {
      const prototype = await openPrototypePage(browser, "mon-pcs", { theme });
      await openScene(page, "devices", theme, desktop);
      await expectEasyToUse(page, "All Devices");
      await expectSamePicture(page, prototype, { page: "main.content", ...menuParts, "top bar": "header.topbar" });
      await expectSameWords(page, prototype, "main.content :is(h1, h2, th, td, .chip, .ban)");
    });

    for (const state of ["loading", "empty", "error"]) {
      test(`All Devices, ${state}`, async ({ page, browser }) => {
        const prototype = await openPrototypePage(browser, "mon-pcs", { theme, state });
        await openScene(page, `devices-${state}`, theme, desktop);
        await expectSamePicture(page, prototype, { page: "main.content" });
        await expectSameWords(page, prototype, "main.content :is(.empty, .ban)");
      });
    }

    for (const [scene, number] of [
      ["clock", "DEV-010"],
      ["multi", "DEV-019"],
      ["multi-own", "DEV-018"],
      ["offline", "DEV-012"],
      ["own", "DEV-025"],
      ["shared", "DEV-023"],
      ["stopped", "DEV-016"],
      ["unassigned", "DEV-028"],
      ["waiting", "DEV-029"],
    ] as const) {
      test(`One device, ${scene}`, async ({ page, browser }) => {
        const prototype = await openPrototypePage(browser, `pc-${number}`, { theme });
        await openScene(page, `device-${scene}`, theme, desktop);
        await expectEasyToUse(page, number);
        for (const title of newPanels)
          await page
            .locator(".stack > .card", { has: page.getByRole("heading", { name: title }) })
            .evaluateAll((panels) => panels.forEach((panel) => panel.setAttribute("hidden", "")));
        await expectSamePicture(page, prototype, { page: "main.content", "top bar": "header.topbar" });
        await expectSameWords(page, prototype, "main.content :is(h1, h2, dt, dd, th, td, .note, .ban, .page-head)");
      });
    }
  });
}

test("a phone shows each device as a card, and nothing is cut off", async ({ page }) => {
  for (const scene of [
    "devices",
    "devices-empty",
    "device-again",
    "device-clock",
    "device-multi",
    "device-own",
    "device-private",
    "device-unassigned",
    "device-maybe",
    "device-before",
  ]) {
    await openScene(page, scene, "light", phone);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), scene).toBe(phone.width);
    await expectEasyToUse(page, scene);
  }
});

test("One device says who used it, from when to when, also before it was removed and joined again", async ({
  page,
}) => {
  await openScene(page, "device-again", "light", desktop);
  const panel = (title: string) =>
    page.locator(".stack > .card", { has: page.getByRole("heading", { name: title, exact: true }) });
  const row = (title: string, name: RegExp) => panel(title).getByRole("row", { name });

  const now = row("Who used this device", /Rohan Kulkarni/);
  await expect(now).toContainText(/30 Nov 2026\s*09:04/);
  for (const words of ["One-person device", "DEV-012", "Until now", "22 days 2h"])
    await expect(now).toContainText(words);
  const before = row("Who used this device", /Leela Mohan/);
  await expect(before).toContainText(/DEV-004\s*04 Mar 2026\s*10:00\s*30 Oct 2026\s*17:20\s*240 days 7h/);
  await expect(panel("Who used this device")).toContainText(
    "DayDesk knows who had this device since 04 Mar 2026, 10:00. Who used it before was never recorded.",
  );
  await expect(row("This device joined before", /DEV-004/)).toContainText("DEX-HO-OLD-04");

  const last = row("Network connections", /Wi-Fi/);
  await expect(last).toContainText(/19 Dec 2026\s*09:05/);
  for (const words of ["Not known", "Device last seen", "9h 47m", "at least"]) await expect(last).toContainText(words);
  await expect(page.getByRole("link", { name: "All of this device" })).toHaveAttribute(
    "href",
    "/mon-network?device=DEV-012",
  );

  // No table is cut off on a small laptop.
  expect(
    await page
      .locator(".stack .scroll")
      .evaluateAll((all) => all.filter((of) => of.scrollWidth > of.clientWidth).length),
  ).toBe(0);
});

test("a company's laptop with private accounts says who owns it, what is monitored and what isn't", async ({
  page,
}) => {
  await openScene(page, "device-private", "light", desktop);
  const setUp = page.locator(".card", { has: page.getByRole("heading", { name: "Set-up", exact: true }) });
  await expect(setUp).toContainText("Company-owned");
  await expect(setUp).toContainText(/Monitored accounts\s*DEMOEXP\\rahul\.v/);
  await expect(setUp).toContainText("Every other account is private: nothing is recorded in it.");
  await expect(page.getByText("Not collected on a device with private accounts.")).toBeVisible();
  await expect(page.getByText("OptiPlex").or(page.getByText("ThinkPad")).first()).toBeVisible();
  await expect(page.getByText("Waiting for an update.")).toBeVisible();
  await page.getByRole("button", { name: "Edit set-up" }).click();
  const popup = page.getByRole("dialog");
  await expect(popup.getByLabel("Monitored accounts")).toHaveValue("selected");
  await expect(popup.getByLabel("rahul.v")).toBeChecked();
  await expectEasyToUse(page, "Edit set-up");
});

test("One device says plainly what it doesn't have", async ({ page }) => {
  await openScene(page, "device-own", "light", desktop);
  await expect(page.getByText("Not collected on an employee-owned device.")).toBeVisible();
  await openScene(page, "device-unassigned", "light", desktop);
  await expect(page.getByText("Given once this device is set up and in contact")).toBeVisible();
  await expect(page.getByText("Nobody yet, or nobody whom you see.")).toBeVisible();
});

test("the device ID and the computer's UUID stand on One device, and in no list", async ({ page }) => {
  const { deviceNumber, hardware } = demoDevice("DEV-010");
  await openScene(page, "device-clock", "light", desktop);
  const panel = page.locator(".card", { has: page.getByRole("heading", { name: "Hardware inventory" }) });
  await expect(panel).toContainText(deviceWords(deviceNumber!));
  await expect(panel).toContainText(hardware!.uuid!);
  for (const scene of ["devices", "network"]) {
    await openScene(page, scene, "light", desktop);
    await expect(page.getByText("DEV-010").first()).toBeVisible();
    await expect(page.locator("body")).not.toContainText(deviceWords(deviceNumber!));
    await expect(page.locator("body")).not.toContainText(hardware!.uuid!);
  }
});

test("an Admin is asked whether a device is an earlier one, and has to choose", async ({ page }) => {
  await openScene(page, "device-maybe", "light", desktop);
  await expect(page.getByText("This may be DEV-004 again.")).toBeVisible();
  await page.getByRole("button", { name: "Say if it is" }).click();
  const popup = page.getByRole("dialog");
  await expect(popup).toContainText("Is DEV-010 the device that was DEV-004?");
  await expect(popup.getByLabel("Is it the same device?")).toHaveValue("");
  await expectEasyToUse(page, "Is it the same device?");
});

test("the earlier number of a device leads to the one that it has now", async ({ page }) => {
  await openScene(page, "device-before", "light", desktop);
  await expect(page.getByText("DayDesk was installed on this device again")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open DEV-030" })).toHaveAttribute("href", "/device-DEV-030");
});
