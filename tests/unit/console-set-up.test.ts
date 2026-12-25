import { NextRequest } from "next/server";
import { AuthWeakPasswordError } from "@supabase/supabase-js";
import { afterEach, expect, it, vi } from "vitest";
import { setUp } from "@/modules/console/set-up";
import { visitOf } from "@/modules/console/visit";

const { run, admin, captureException } = vi.hoisted(() => ({
  run: vi.fn(),
  admin: { createUser: vi.fn(), updateUserById: vi.fn() },
  captureException: vi.fn(),
}));
vi.mock("@/lib/database/clients", () => ({ asServer: () => ({ auth: { admin } }), run, refusedWith: () => false }));
vi.mock("@sentry/nextjs", () => ({ captureException }));
afterEach(() => void vi.resetAllMocks());

/** Sends the first page of the set-up. The sign-in service answers that the password is on its list of leaked ones. */
async function answerFor(auth_user_id: string | null) {
  const refused = { data: { user: null }, error: new AuthWeakPasswordError("weak", 422, ["pwned"]) };
  admin.createUser.mockResolvedValue(refused);
  admin.updateUserById.mockResolvedValue(refused);
  run.mockResolvedValue({ ok: true, wait_seconds: 0, admin_id: "someone", auth_user_id });
  const body = new FormData();
  const typed = { step: "details", product_id: "made up", name: "Binu Thomas", email: "binu@mail.test" };
  for (const [name, value] of Object.entries({ ...typed, password: "Long-made-up-1", again: "Long-made-up-1" }))
    body.set(name, value);
  const request = new NextRequest("https://console.test/set-up/link", { method: "POST", body });
  return (await setUp(await visitOf(request, ["set-up", "link"]))).text();
}

it.each([
  ["a new Product Admin", null],
  ["one who begins again", "their sign-in"],
])("tells %s that the password is on a list of leaked ones, and saves nothing", async (_who, signIn) => {
  const page = await answerFor(signIn);
  expect(page).toContain("This password has appeared in a known leak. Choose another one.");
  expect(page).toContain("binu@mail.test");
  expect(page).not.toContain("Long-made-up-1");
  expect(run.mock.calls.map(([, name]) => String(name))).toEqual(["console_set_up_start"]);
  expect(captureException).not.toHaveBeenCalled();
});
