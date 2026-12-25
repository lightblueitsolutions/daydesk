import { expect, it } from "vitest";
import { failedWords, lengthWords, placeWords, whenWords } from "@/modules/recordings/clips";

it("the length and the place of a clip are written as in the prototype", () => {
  expect([120, 54, 90, 600].map(lengthWords)).toEqual(["2m 00s", "0m 54s", "1m 30s", "10m 00s"]);
  expect([0, 42.7, 125].map(placeWords)).toEqual(["0:00", "0:42", "2:05"]);
});

it("a clip has the time of its own place, with the year only when it is another", () => {
  const at = "2026-12-21T20:22:00Z";
  expect(whenWords({ at, time_zone: "Asia/Kolkata" }, "2026-12-22")).toBe("22 Dec 01:52");
  expect(whenWords({ at, time_zone: "Europe/London" }, "2027-01-02")).toBe("21 Dec 2026 20:22");
});

it("one that failed says so, and blames the internet only when the device was offline", () => {
  expect(failedWords({ device_offline: true })).toBe("Recording failed: device went offline.");
  expect(failedWords({ device_offline: false })).toBe("Recording failed.");
});
