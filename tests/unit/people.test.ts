import { expect, test } from "vitest";
import { emailProblem, mobileFrom, mobileProblem, nameParts } from "../../src/modules/people/typed";

test.each([
  ["Lakshmi Rao", { first_name: "Lakshmi", last_name: "Rao" }],
  ["  Biju ", { first_name: "Biju", last_name: "" }],
  ["Ayesha  Bint  Omar", { first_name: "Ayesha", last_name: "Bint Omar" }],
  ["", { first_name: "", last_name: "" }],
])("%j has these parts", (typed, parts) => expect(nameParts(typed)).toEqual(parts));

test("a name that didn't change keeps the parts it had", () => {
  const was = { first_name: "Mary Ann", last_name: "Thomas" };
  expect(nameParts("Mary Ann Thomas", was)).toEqual(was);
  expect(nameParts("Mary Thomas", was)).toEqual({ first_name: "Mary", last_name: "Thomas" });
});

test.each([
  ["98450 00000", "+919845000000"],
  ["098450 00000", "+919845000000"],
  ["+91 98450-00000", "+919845000000"],
  ["+971 50 000 0000", "+971500000000"],
  ["", ""],
])("the mobile number %j is kept as %j", (typed, kept) => {
  expect(mobileFrom(typed)).toBe(kept);
  expect(mobileProblem(kept)).toBeUndefined();
});

test.each(["98", "+91 9845", "+91 48400 01100", "0484 000 1100", "+0 1234567", "abc"])(
  "%j is not a mobile number",
  (typed) => expect(mobileProblem(mobileFrom(typed))).toBe("Enter a mobile number like +91 98450 00000."),
);

test("an email address has a name, an @ and a website", () => {
  expect(emailProblem("asha@mail.test")).toBeUndefined();
  for (const wrong of ["", "asha", "asha@mail", "a b@mail.test"]) expect(emailProblem(wrong)).toBeTruthy();
});
