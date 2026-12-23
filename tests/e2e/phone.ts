import { expect, type Locator, type Page } from "@playwright/test";

/** The widths of 03-screens.md section 11. */
export const widths = [1280, 768, 360] as const;

/** Lists every visible control whose tap area is under 44 x 44 px. A link inside a sentence doesn't count. */
export function tooSmall(place: Locator) {
  return place.evaluate((root) => {
    const small: string[] = [];
    const inSentence = (one: Element) =>
      one.matches("a") &&
      (one.closest("p") !== null ||
        [...one.parentElement!.childNodes].some(
          (node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim(),
        ));
    for (const control of root.querySelectorAll<HTMLElement>("a, button, input, select, textarea, summary, .sw")) {
      if (!control.checkVisibility({ visibilityProperty: true }) || control.closest(".sw input") || inSentence(control))
        continue;
      // A link that covers its row or its card, and a box whose words can be tapped too.
      const whole = control.matches(".rowlink")
        ? control.closest("tr")
        : control.matches(".cover")
          ? control.offsetParent
          : control.matches("input")
            ? control.closest("label")
            : null;
      const area = control.getBoundingClientRect();
      // A small box can be tapped in the space around it.
      const { content, position, width: wide, height: high } = getComputedStyle(control, "::before");
      const space = content !== "none" && position === "absolute" ? [parseFloat(wide), parseFloat(high)] : [0, 0];
      const around = whole?.getBoundingClientRect() ?? area;
      const [width, height] = [
        Math.max(area.width, around.width, space[0]!),
        Math.max(area.height, around.height, space[1]!),
      ];
      if (width < 43.9 || height < 43.9)
        small.push(`${control.outerHTML.slice(0, 110)} ${Math.round(width)}x${Math.round(height)}`);
    }
    return small;
  });
}

/** How far the page reaches past the screen, and what reaches there. */
export const tooWide = (page: Page) =>
  page.evaluate(() => {
    const screen = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth <= screen) return [];
    const far = [...document.querySelectorAll("main *")].filter(
      (one) => one.getBoundingClientRect().right > screen + 1,
    );
    return [`${document.documentElement.scrollWidth} px`, ...far.slice(0, 3).map((one) => one.outerHTML.slice(0, 110))];
  });

/** Tables that aren't a list of cards, or have a value without the name of its column. */
export const notCards = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("main table, dialog table")].flatMap((table) => {
      const row = [...table.querySelectorAll("tbody tr")].find((one) => one.checkVisibility());
      if (!row) return [];
      if (getComputedStyle(row).display !== "block") return [`not a card: ${row.outerHTML.slice(0, 110)}`];
      const nameless = [...row.children].filter(
        (cell) => !cell.hasAttribute("data-l") && !cell.hasAttribute("colspan"),
      );
      return nameless.map((cell) => `no name: ${cell.outerHTML.slice(0, 110)}`);
    }),
  );

/** Buttons that do nothing when pressed: no handler, and no form that they send. */
export const deadButtons = (page: Page) =>
  page.evaluate(() => {
    const propsOf = (one: Element) => {
      const key = Object.keys(one).find((name) => name.startsWith("__reactProps$"));
      return key ? (one as unknown as Record<string, Record<string, unknown>>)[key]! : {};
    };
    return [...document.querySelectorAll<HTMLButtonElement>("button")]
      .filter((one) => one.checkVisibility() && !one.disabled)
      .filter(
        (one) =>
          !Object.keys(propsOf(one)).some((name) => /^(on(Click|Pointer|Mouse)|formAction|popoverTarget)/.test(name)),
      )
      .filter((one) => !(one.type === "submit" && one.form))
      .map((one) => one.outerHTML.slice(0, 110));
  });

/** Whether these stand one under the other: all from the same left edge, each lower than the one before. */
export async function expectOneList(parts: Locator) {
  const boxes = await parts.evaluateAll((all) =>
    all.map((one) => one.getBoundingClientRect()).map(({ x, y, bottom }) => ({ x, y, bottom })),
  );
  expect(boxes.length).toBeGreaterThan(1);
  expect(new Set(boxes.map(({ x }) => Math.round(x))).size).toBe(1);
  boxes.slice(1).forEach(({ y }, place) => expect(y).toBeGreaterThanOrEqual(boxes[place]!.bottom));
}
