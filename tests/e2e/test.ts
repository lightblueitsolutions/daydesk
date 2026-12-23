import { test as base } from "@playwright/test";

export * from "@playwright/test";

/** Closes the windows that a test opened itself. Playwright only closes its own, and hundreds of open ones fill the memory. */
export const test = base.extend<{ windows: void }>({
  windows: [
    async ({ browser }, use) => {
      await use();
      await Promise.all(browser.contexts().map((context) => context.close()));
    },
    { auto: true },
  ],
});
