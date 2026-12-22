import { expect, test } from "@playwright/test";
import { testCronSecret } from "./stand-ins";

test("the scheduler's tick runs the background jobs, and nobody else can start them", async ({ request }) => {
  for (const headers of [undefined, { authorization: "Bearer wrong" }])
    expect((await request.get("/api/jobs", { headers })).status()).toBe(404);
  const tick = await request.get("/api/jobs", { headers: { authorization: `Bearer ${testCronSecret}` } });
  expect(tick.status()).toBe(200);
  expect(await tick.json()).toEqual({ failing: 0 });
});
