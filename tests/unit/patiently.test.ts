import { expect, test, vi } from "vitest";
import { DatabaseRefusal } from "../../src/lib/database/clients";
import { patiently } from "../../src/lib/patiently";

const pauses = [1, 1];

test("work that fails for a moment is tried again, three times in all", async () => {
  const busy = new DatabaseRefusal("no answer in time", "export_rows", 0);
  const once = vi.fn().mockRejectedValueOnce(busy).mockResolvedValue("rows");
  expect(await patiently(once, pauses)).toBe("rows");
  expect(once).toHaveBeenCalledTimes(2);

  const never = vi.fn().mockRejectedValue(new Error("The file store answered 503"));
  await expect(patiently(never, pauses)).rejects.toThrow("503");
  expect(never).toHaveBeenCalledTimes(3);
});

test("a refusal is final", async () => {
  const no = vi.fn().mockRejectedValue(new DatabaseRefusal("forbidden", "export_rows", 400));
  await expect(patiently(no, pauses)).rejects.toThrow("forbidden");
  expect(no).toHaveBeenCalledTimes(1);
});
