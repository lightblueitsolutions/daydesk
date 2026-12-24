import { expect, it } from "vitest";
import { oddUninstalls, demoUninstalls } from "@/app/fixtures/uninstall";
import { mayOpenUninstall, statusOf } from "@/modules/uninstall/uninstall";

it("says how each request went", () => {
  expect([...demoUninstalls.requests, ...oddUninstalls.requests].map((one) => statusOf(one)[1])).toEqual([
    "Code sent to Divya Nair",
    "Not approved (unknown User ID)",
    "Approved · waiting for the PC",
    "Approved · uninstall ran",
    "Not approved (unknown User ID)",
    "Not approved (this person can't approve)",
    "Not approved (the PC was offline)",
    "Not approved (asked again)",
    "Not approved (not answered in time)",
    "Code not sent to Divya Nair",
    "Not approved (the approver can't approve any more)",
  ]);
});

it("is for those who may change how PCs are set up", () => {
  expect(mayOpenUninstall(["monitoring.view", "pcs.view", "pcs.manage"])).toBe(true);
  expect(mayOpenUninstall(["monitoring.view", "pcs.view"])).toBe(false);
});
