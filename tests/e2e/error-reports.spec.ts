import { createServer, type Server } from "node:http";
import { gunzipSync } from "node:zlib";
import { expect, test } from "@playwright/test";
import { errorCollectorPort, testCronSecret } from "./stand-ins";

/** Stands in for Sentry and keeps every error report that the site sends. */
let collector: Server;
const messages: string[] = [];
const received: { raw: string; event: { exception?: { values: { value: string }[] }; environment?: string } }[] = [];

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  collector = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const body = Buffer.concat(chunks);
      const raw = (request.headers["content-encoding"] === "gzip" ? gunzipSync(body) : body).toString();
      messages.push(raw);
      const lines = raw.split("\n");
      lines.forEach((line, index) => {
        if (line.startsWith('{"type":"event"')) received.push({ raw, event: JSON.parse(lines[index + 1] ?? "{}") });
      });
      response.writeHead(200, { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }).end("{}");
    });
  });
  await new Promise<void>((resolve) => collector.listen(errorCollectorPort, "127.0.0.1", resolve));
});
test.afterAll(() => new Promise((resolve) => collector.close(resolve)));
test.beforeEach(() => {
  messages.length = 0;
  received.length = 0;
});

const personal = /asha|example\.com|98470|203\.0\.113/;

test("an error in the browser is reported without personal data", async ({ page }) => {
  await page.goto("/?code=481920");
  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error("Browser check for asha@example.com on +91 98470 12345");
    }, 0);
  });
  await expect.poll(() => received.length).toBe(1);
  expect(received[0]?.event.exception?.values[0]?.value).toBe("Browser check for [email] on [phone]");
  expect(received[0]?.raw).not.toMatch(personal);
  expect(received[0]?.raw).not.toContain("481920");
  expect(received[0]?.raw).not.toContain('"user"');
});

test("a thrown text on a page with a code in its address is reported without the address details", async ({ page }) => {
  await page.goto("/?code=481920&email=asha@example.com");
  await page.evaluate(() => {
    const script = document.createElement("script");
    script.textContent = "setTimeout(() => { throw 'Text check' }, 0)";
    document.body.append(script);
  });
  await expect.poll(() => received.length).toBe(1);
  expect(received[0]?.raw).toContain("Text check");
  expect(received[0]?.raw).not.toMatch(personal);
  expect(received[0]?.raw).not.toContain("481920");
});

test("nothing but errors is sent", async ({ page }) => {
  await page.goto("/");
  await page.waitForTimeout(1000);
  expect(messages).toEqual([]);
});

test("an error on the server is reported without personal data", async ({ request }) => {
  const response = await request.get("/api/error-check?email=asha@example.com", {
    headers: { authorization: `Bearer ${testCronSecret}`, "x-forwarded-for": "203.0.113.42", cookie: "session=asha" },
  });
  expect(response.status()).toBe(500);
  await expect.poll(() => received.length).toBe(1);
  expect(received[0]?.event.exception?.values[0]?.value).toBe("Error check for [email] on [phone]");
  expect(received[0]?.raw).not.toMatch(personal);
  expect(received[0]?.raw).not.toContain("session=");
});

test("nobody can start an error check without the scheduler's key", async ({ request }) => {
  for (const headers of [undefined, { authorization: "Bearer wrong" }, { authorization: "Bearer " }]) {
    expect((await request.get("/api/error-check", { headers })).status()).toBe(404);
  }
  expect(received).toHaveLength(0);
});
