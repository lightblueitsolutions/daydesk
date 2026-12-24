import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect, test, type Browser, type Page } from "@playwright/test";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";
import { prototypeInDevices } from "./device-words";

export type Theme = "light" | "dark";
type Box = { x: number; y: number; width: number; height: number };

/** The prototype's clock stands still at this moment, so the product's must too. */
export const prototypeNow = "2026-12-22T11:40:00+05:30";

const fontFiles = "node_modules/@fontsource-variable";
const prototypeFonts = [
  ["Source Sans 3", "source-sans-3", "200 900"],
  ["Source Code Pro", "source-code-pro", "200 900"],
]
  .map(([name, folder, weights]) => {
    const file = `${fontFiles}/${folder}/files/${folder}-latin-wght-normal.woff2`;
    if (!existsSync(file)) throw new Error(`${file} is missing`);
    const data = readFileSync(file).toString("base64");
    return `@font-face{font-family:"${name}";font-weight:${weights};src:url(data:font/woff2;base64,${data}) format("woff2")}`;
  })
  .join("");

/** Opens a prototype screen as one person sees it, without the parts 03-screens.md section 17 leaves out. */
export async function openPrototype(
  browser: Browser,
  address: string,
  options: {
    theme: Theme;
    viewport?: { width: number; height: number };
    state?: string;
    person?: string;
    signedOut?: boolean;
  },
) {
  const context = await browser.newContext({
    viewport: options.viewport ?? { width: 1280, height: 800 },
    colorScheme: options.theme,
    timezoneId: "Asia/Kolkata",
    locale: "en-IN",
  });
  const page = await context.newPage();
  await page.route(/fonts\.googleapis\.com/, (route) =>
    route.fulfill({ contentType: "text/css", body: prototypeFonts }),
  );
  await page.route(/fonts\.gstatic\.com/, (route) => route.abort());
  await page.route(/\/prototype\/src\/\w+\.js$/, (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: prototypeInDevices(readFileSync(fileURLToPath(route.request().url()), "utf8")),
    }),
  );
  await page.clock.setFixedTime(prototypeNow);
  await page.addInitScript((chosen) => localStorage.setItem("daydesk-proto-v1", JSON.stringify(chosen)), {
    user: options.person ?? "40128301",
    theme: options.theme,
    screen: options.state ?? "normal",
    signedIn: options.signedOut ? 0 : 1,
  });
  await page.goto(`${pathToFileURL("prototype/src/index.html")}#${address}`);
  await page.addStyleTag({
    content:
      '[data-act="accent"],.topban:has([data-act="state"]){display:none!important}' +
      // Its columns have no height, so its charts are empty. The product repairs that (product.css).
      ".cols .c{height:100%}" +
      "*,*::before,*::after{animation:none!important;transition:none!important}",
  });
  await page.evaluate(() => document.fonts.ready);
  return page;
}

/** Stops the product's movement and clock, so two pictures of the same thing are the same. */
export async function holdStill(page: Page) {
  await page.addStyleTag({ content: "*,*::before,*::after{animation:none!important;transition:none!important}" });
  await page.evaluate(() => Promise.all([...document.fonts].map((font) => font.load())));
  const clock = page.locator(".topbar .tclock");
  if (await clock.count()) await expect(clock).toHaveText(/^\d\d:\d\d/);
}

/** Opens a made-up page of the product at the prototype's moment. */
export async function openScene(page: Page, scene: string, theme: Theme, viewport: { width: number; height: number }) {
  await page.setViewportSize(viewport);
  await page.emulateMedia({ colorScheme: theme });
  await page.clock.setFixedTime(prototypeNow);
  await page.goto(`/fixtures/${scene}`);
  await holdStill(page);
}

/** A picture can hide a wrong word, so every word that can be seen is compared too. */
export async function expectSameWords(page: Page, prototype: Page, part: string) {
  const words = async (of: Page) =>
    (await of.locator(part).filter({ visible: true }).allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim());
  expect(await words(page)).toEqual(await words(prototype));
}

/** Fails if more than 2% of any part of the picture differs (04-architecture.md section 23). */
export async function expectSamePicture(product: Page, prototype: Page, parts: Record<string, string>) {
  const shots = {
    product: PNG.sync.read(await product.screenshot()),
    prototype: PNG.sync.read(await prototype.screenshot()),
  };
  const { width, height } = shots.prototype;
  expect({ width: shots.product.width, height: shots.product.height }).toEqual({ width, height });
  for (const [part, selector] of Object.entries(parts)) {
    const box = await visibleBox(prototype, selector, width, height);
    expect.soft(await visibleBox(product, selector, width, height), `${part}: place and size`).toEqual(box);
    await comparePart(part, crop(shots.product, box), crop(shots.prototype, box));
  }
}

/** The same for one part on its own, wherever it sits on the two pages. */
export async function expectSamePart(product: Page, prototype: Page, part: string, selector: string) {
  const picture = async (page: Page) =>
    PNG.sync.read(await page.locator(selector).filter({ visible: true }).first().screenshot());
  const [ours, theirs] = [await picture(product), await picture(prototype)];
  expect([ours.width, ours.height], `${part}: size`).toEqual([theirs.width, theirs.height]);
  await comparePart(part, ours, theirs);
}

async function comparePart(part: string, ours: PNG, theirs: PNG) {
  const { width, height } = theirs;
  const marked = new PNG({ width, height });
  const share = pixelmatch(ours.data, theirs.data, marked.data, width, height, { threshold: 0.1 }) / (width * height);
  if (share > 0) {
    for (const [name, picture] of Object.entries({ product: ours, prototype: theirs, difference: marked })) {
      await test.info().attach(`${part} ${name}`, { body: PNG.sync.write(picture), contentType: "image/png" });
    }
  }
  test.info().annotations.push({ type: "difference", description: `${part}: ${(share * 100).toFixed(2)}%` });
  expect.soft(share, `${part}: share of the picture that differs`).toBeLessThanOrEqual(0.02);
}

async function visibleBox(page: Page, selector: string, width: number, height: number): Promise<Box> {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`${selector} isn't on the page`);
  const x = Math.max(0, Math.round(box.x));
  const y = Math.max(0, Math.round(box.y));
  return {
    x,
    y,
    width: Math.min(width, Math.round(box.x + box.width)) - x,
    height: Math.min(height, Math.round(box.y + box.height)) - y,
  };
}

function crop(picture: PNG, box: Box) {
  const part = new PNG({ width: box.width, height: box.height });
  PNG.bitblt(picture, part, box.x, box.y, box.width, box.height, 0, 0);
  return part;
}
