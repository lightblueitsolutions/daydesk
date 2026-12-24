import { expect, test } from "vitest";
import {
  budgetHours,
  budgetLook,
  budgetsAddress,
  currencyChoices,
  longDay,
  perUnitWords,
  rateWords,
  signOf,
  spentWords,
  type BudgetLine,
} from "@/modules/work/billing";

const line: BudgetLine = { used_min: 0, budget_min: 6000, budget_amount: null, is_over: false };

test("a budget turns yellow above 80% and red when it is used up", () => {
  expect(budgetLook(line)).toMatchObject({ percent: 0, mark: "success", words: "0% used" });
  expect(budgetLook({ ...line, used_min: 4800 })).toMatchObject({ mark: "success", words: "80% used" });
  expect(budgetLook({ ...line, used_min: 4860 })).toMatchObject({ mark: "warning", words: "81% used" });
  // Never 100% before it is.
  expect(budgetLook({ ...line, used_min: 5999 })).toMatchObject({ percent: 99, words: "99% used" });
  expect(budgetLook({ ...line, used_min: 6000, is_over: true })).toMatchObject({
    percent: 100,
    mark: "danger",
    words: "Over budget",
  });
});

test("the budget that is further decides, and a hidden amount never shows as a share", () => {
  const both = { ...line, used_min: 600, budget_amount: 1000 };
  expect(budgetLook({ ...both, used_amount: 900 })).toMatchObject({ percent: 90, mark: "warning" });
  expect(budgetLook(both)).toMatchObject({ percent: 10 });
  const money = { ...both, budget_min: null };
  expect(budgetLook(money)).toBeUndefined();
  expect(spentWords(both, "INR")).toEqual([]);
  expect(spentWords({ ...both, used_amount: 900.5, unpriced_min: 0 }, "INR")).toEqual(["₹900.50 used"]);
  expect(spentWords({ ...both, used_amount: 0, unpriced_min: 90 }, "INR")).toEqual(["₹0 used", "1.5h without a rate"]);
});

test("rates and days are written as in the design", () => {
  expect(rateWords({ amount: 180, currency: "AED" }, "INR")).toBe("AED 180 / hour");
  expect(rateWords({ amount: 1200, currency: "INR" }, "INR")).toBe("₹1,200 / hour");
  expect(rateWords({ amount: 0.5, currency: "INR" }, "INR")).toBe("₹0.50 / hour");
  expect(rateWords({ amount: 1200, currency: "INR" }, "AED")).toBe("INR 1,200 / hour");
  expect([1, 89.4, 23.131234].map(perUnitWords)).toEqual(["1.00", "89.40", "23.131234"]);
  // The smallest that can be typed.
  expect(perUnitWords(0.000001)).toBe("0.000001");
  expect([longDay("2026-12-01"), longDay("2026-12-21")]).toEqual(["01 Dec 2026", "21 Dec 2026"]);
  expect([budgetHours(7200), budgetHours(450)]).toEqual(["120h", "7.5h"]);
  expect([signOf("INR"), signOf("AED")]).toEqual(["₹", "AED"]);
});

test("every currency in use can be picked once, the usual ones first", () => {
  const all = currencyChoices(["INR", "USD", "INR"]);
  expect(all.slice(0, 2)).toEqual([
    { value: "INR", label: "INR · Indian Rupee" },
    { value: "USD", label: "USD · US Dollar" },
  ]);
  const codes = all.map(({ value }) => value);
  expect(new Set(codes).size).toBe(codes.length);
  expect(codes).toEqual(expect.arrayContaining(["AED", "BHD", "SGD", "ZAR", "LKR"]));
  expect(codes).not.toContain("DEM");
});

test("the address of the budgets keeps the page and the chosen project", () => {
  expect(budgetsAddress({})).toBe("/work-budgets");
  expect(budgetsAddress({ page: 2, chosen: "P004" })).toBe("/work-budgets?page=2&project=P004");
});
