import * as Sentry from "@sentry/nextjs";
import { expect, test, vi } from "vitest";
import { startErrorReports } from "../../src/lib/errors/server";

test("the server runs no part of Sentry that counts requests or visits", () => {
  vi.stubEnv("SENTRY_DSN", "https://public@errors.example/1");
  startErrorReports();
  const client = Sentry.getClient();
  expect(client).toBeDefined();
  for (const counter of ["Http", "ProcessSession"]) {
    expect(client?.getIntegrationByName(counter), counter).toBeUndefined();
  }
  expect(client?.getIntegrationByName("Http.Server")).toBeDefined();
});
