import { expect, test } from "@playwright/test";

/** Asks the real store what a browser asks before it sends an attachment. Nothing is sent and nothing is saved. */
test("the file store takes files from Monitor and Work, and from no other website", async ({ request }) => {
  const rules = (await request.get("/sign-in")).headers()["content-security-policy"] ?? "";
  const store = /https:\/\/[a-z0-9]+\.r2\.cloudflarestorage\.com/.exec(rules)?.[0];
  expect(store, "the site's rules name the store").toBeTruthy();
  const allowed = async (website: string) => {
    const answer = await request.fetch(`${store}/daydesk/live-check`, {
      method: "OPTIONS",
      headers: {
        Origin: website,
        "Access-Control-Request-Method": "PUT",
        "Access-Control-Request-Headers": "content-type",
      },
    });
    const says = answer.headers();
    return {
      website: says["access-control-allow-origin"],
      sends: says["access-control-allow-methods"]?.includes("PUT") ?? false,
      kind: says["access-control-allow-headers"]?.toLowerCase().includes("content-type") ?? false,
    };
  };
  for (const website of ["https://monitor.daydesk.in", "https://work.daydesk.in"])
    expect(await allowed(website), website).toEqual({ website, sends: true, kind: true });
  expect((await allowed("https://example.com")).website).toBeUndefined();
});
