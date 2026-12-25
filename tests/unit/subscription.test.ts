import { describe, expect, it } from "vitest";
import { seatWords } from "@/modules/messages/facts";
import { askedWords, firstAsk, seatsTaken, seatsTyped, usedWords } from "@/modules/subscription/plan";

const plan = {
  plan: "both",
  currency: "INR",
  device_seats: 10,
  device_price: 500,
  shared_seats: 4,
  shared_price: 300,
  devices_used: 0,
  shared_used: 0,
  devices_waiting: 0,
  shared_waiting: 0,
} as const;

describe("which seats are taken", () => {
  it("a shared device takes a seat for shared devices, and a monitored one when those are full", () => {
    expect(seatsTaken({ ...plan, devices_used: 7, shared_used: 3 })).toEqual({ monitored: 4, shared: 3, moved: 0 });
    expect(seatsTaken({ ...plan, devices_used: 9, shared_used: 6 })).toEqual({ monitored: 5, shared: 4, moved: 2 });
    expect(seatsTaken({ ...plan, shared_seats: 0, devices_used: 4, shared_used: 4 })).toEqual({
      monitored: 4,
      shared: 0,
      moved: 4,
    });
  });
});

describe("the line on All Devices", () => {
  it("names each kind with its price", () => {
    expect(usedWords({ ...plan, devices_used: 7, shared_used: 3 })).toBe(
      "4 of 10 monitored device seats used, ₹500 each, also when several people use the device · 3 of 4 shared device seats used, ₹300 each",
    );
    expect(usedWords({ ...plan, device_seats: 0, devices_used: 3, shared_used: 3 })).toBe(
      "3 of 4 shared device seats used, ₹300 each",
    );
  });
  it("stays as it was for a company that has one kind and one price", () => {
    expect(usedWords({ ...plan, shared_seats: 0, shared_price: 500, devices_used: 7, shared_used: 3 })).toBe(
      "7 of 10 device seats used · ₹500 per device however it is used, including a multi-user device used by several people",
    );
  });
  it("says what a shared device would cost once that is another price", () => {
    expect(usedWords({ ...plan, shared_seats: 0, devices_used: 7, shared_used: 3 })).toBe(
      "7 of 10 monitored device seats used, ₹500 each, also when several people use the device",
    );
  });
});

describe("asking for seats", () => {
  const typed = (boxes: Record<string, string>) => {
    const form = new FormData();
    for (const [name, value] of Object.entries(boxes)) form.set(name, value);
    return form;
  };

  it("begins with what is waiting, or else with one of the kind that the company has", () => {
    expect(firstAsk({ ...plan, devices_waiting: 3, shared_waiting: 1 })).toEqual({ devices: 2, shared: 1 });
    expect(firstAsk({ ...plan, devices_waiting: 2, shared_waiting: 2 })).toEqual({ devices: 0, shared: 2 });
    expect(firstAsk(plan)).toEqual({ devices: 1, shared: 0 });
    expect(firstAsk({ ...plan, device_seats: 0 })).toEqual({ devices: 0, shared: 1 });
  });

  it("reads each box, and an empty one asks for nothing", () => {
    const form = typed({ devices: " 12 ", shared: "", work: "10001" });
    expect([seatsTyped(form, "devices"), seatsTyped(form, "shared"), seatsTyped(form, "work")]).toEqual([
      12,
      0,
      undefined,
    ]);
  });

  it("says what was asked for", () => {
    expect(askedWords(typed({ devices: "3", shared: "1", work: "0" }))).toBe(
      "3 monitored device seats and 1 shared device seat",
    );
    expect(askedWords(typed({ work: "1" }))).toBe("1 Work seat");
  });
});

describe("a request in words", () => {
  const asked = { device_seats: 0, shared_seats: 0, work_seats: 0 };
  it("puts 'more' in front of the first part only", () => {
    expect(seatWords({ ...asked, device_seats: 2, shared_seats: 1, work_seats: 1 }, "more ")).toBe(
      "2 more monitored device seats, 1 shared device seat and 1 Work seat",
    );
    expect(seatWords({ ...asked, shared_seats: 3 }, "more ")).toBe("3 more shared device seats");
    expect(seatWords({ ...asked, work_seats: 1 }, "more ")).toBe("1 more Work seat");
  });
  it("can be one from before there were seats for shared devices", () => {
    expect(seatWords({ device_seats: 3, work_seats: 0 })).toBe("3 monitored device seats");
  });
});
