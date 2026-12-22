import { afterEach, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllEnvs());

const pagesInclude = async (settings: Record<string, string>) => {
  vi.resetModules();
  vi.stubEnv("FIXTURES", "");
  for (const [name, value] of Object.entries(settings)) vi.stubEnv(name, value);
  const { default: config } = await import("../../next.config");
  return config.pageExtensions;
};

it("the live site is built without the made-up pages", async () => {
  expect(await pagesInclude({ VERCEL_ENV: "production" })).not.toContain("fixture.tsx");
});

it("a preview is built with them", async () => {
  expect(await pagesInclude({ VERCEL_ENV: "preview" })).toContain("fixture.tsx");
});
