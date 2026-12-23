import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { signedLink } from "@/lib/file-store/sign";
import { fileStore } from "./stand-ins";

// The stand-in answers as the real store does, so that the tests of the screens mean something.
const link = (method: "GET" | "PUT" | "DELETE", path: string, more: object = {}) =>
  signedLink({
    method,
    address: `${fileStore.FILE_STORE_ADDRESS}/files/${path}`,
    key: fileStore.CLOUDFLARE_R2_ACCESS_KEY_ID,
    secret: fileStore.CLOUDFLARE_R2_SECRET_ACCESS_KEY,
    region: "auto",
    seconds: 300,
    ...more,
  });
const text = { "content-type": "text/plain" };
const put = (address: string, body: string, headers: Record<string, string> = text) =>
  fetch(address, { method: "PUT", body, headers }).then(({ status }) => status);

test("a link opens one file, for 5 minutes", async () => {
  const path = `${randomUUID()}.txt`;
  const upload = link("PUT", path, { headers: { ...text, "content-length": "5" } });
  expect(await put(upload, "longer")).toBe(403);
  expect(await put(upload, "hello", { "content-type": "text/html" })).toBe(403);
  expect(await put(upload, "hello")).toBe(200);
  expect(await (await fetch(link("GET", path))).text()).toBe("hello");
  const sixMinutesOld = link("GET", path, { now: new Date(Date.now() - 6 * 60_000) });
  expect((await fetch(sixMinutesOld)).status).toBe(403);
  expect((await fetch(`${fileStore.FILE_STORE_ADDRESS}/files/${path}`)).status).toBe(403);
  // The everyday key can't delete. The clean-up key can do nothing else.
  expect((await fetch(link("DELETE", path), { method: "DELETE" })).status).toBe(403);
  const cleaner = {
    key: fileStore.CLOUDFLARE_R2_CLEANUP_ACCESS_KEY_ID,
    secret: fileStore.CLOUDFLARE_R2_CLEANUP_SECRET_ACCESS_KEY,
  };
  expect((await fetch(link("GET", path, cleaner))).status).toBe(403);
  expect((await fetch(link("DELETE", path, cleaner), { method: "DELETE" })).status).toBe(204);
  expect((await fetch(link("GET", path))).status).toBe(404);
});

test("pages may show pictures from the store and send files to it, and nowhere else", async ({ request }) => {
  const rules = (await request.get("/sign-in")).headers()["content-security-policy"]!;
  for (const rule of ["img-src", "media-src", "connect-src"])
    expect(rules.split("; ").find((one) => one.startsWith(rule))).toContain(fileStore.FILE_STORE_ADDRESS);
  expect(rules).not.toContain("*");
});
