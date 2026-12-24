import { describe, expect, it } from "vitest";
import { alertText, firesWhen, isUrgent } from "@/modules/alerts/alerts";
import { flagText, flagTitle, reasonWords, riskOf, type Flag } from "@/modules/insights/insights";
import { productWords } from "@/modules/words/words";

const flag = (kind: Flag["kind"], detail: Flag["detail"], more: Partial<Flag> = {}): Flag => ({
  id: "1",
  kind,
  day: "2026-12-20",
  days: 1,
  at: "2026-12-20T17:01:00Z",
  who: "Nikhil Das",
  number: "40128671",
  device: "DEV-009",
  app: null,
  zone: "Asia/Kolkata",
  detail,
  ...more,
});
const typing = { typing: 71, usual_typing: 34 };
const hours = {
  minutes: 190,
  from: "2026-12-21T13:30:00Z",
  to: "2026-12-21T16:40:00Z",
  usual_from: "09:30",
  usual_to: "18:30",
};

describe("a flag in words", () => {
  it.each([
    [flag("other_user", typing), "Typing 71 WPM vs usual 34 WPM (last 30 days)"],
    [flag("other_user", { clicks: 18, usual_clicks: 9 }), "Clicks 18 a minute vs usual 9 (last 30 days)"],
    [
      flag("other_user", { ...typing, ...hours }),
      "Typing 71 WPM vs usual 34 WPM; hours 19:00–22:10 vs usual 09:30–18:30 (last 30 days)",
    ],
    [flag("other_user", hours), "Hours 19:00–22:10 vs usual 09:30–18:30 (last 30 days)"],
    [
      flag("steady_input", { gap: 30, minutes: 130, input: "moves", app: "Notepad" }),
      "Mouse moves every 30.0 s for 2h 10m, with Notepad in front. Possible jiggler.",
    ],
    [flag("steady_input", { gap: 0.5, minutes: 31, input: "clicks" }), "Clicks every 0.5 s for 31m. Possible jiggler."],
    [
      flag("steady_input", { gap: 30, minutes: 130, input: "moves", app: "Notepad", tool: "Mouse Jiggler" }),
      "Mouse moves every 30.0 s for 2h 10m, with Notepad in front. Possible jiggler: Mouse Jiggler.",
    ],
    [
      flag("steady_input", { app: "Mouse Jiggler", minutes: 20 }),
      "Mouse Jiggler was used for 20m. Such a program can move the mouse by itself.",
    ],
    [flag("productivity", { points: 18, usual: 70 }), "Productivity down 18 points vs the 4-week average"],
    [flag("off_hours", { at: "2026-12-20T17:01:00Z", minutes: 40 }), "Off-hours work: 20 Dec 22:31 (Sunday)"],
    [flag("new_app", { app: "movies.example" }), "Unusual app: movies.example (first time)"],
    [
      flag("new_app", { app: "movies.example" }, { days: 3 }),
      "Unusual app: movies.example (first time) · 3 of the last 7 days",
    ],
  ])("%o", (one, words) => expect(flagText(one, "2026-12-22")).toBe(words));

  it("names the device, unless the flag is about a whole day", () => {
    expect(flagTitle(flag("other_user", typing))).toBe("Nikhil Das · DEV-009");
    expect(flagTitle(flag("productivity", { points: 18 }, { device: null }))).toBe("Nikhil Das");
  });
});

describe("the risk score in words", () => {
  it.each([
    [0, "Fine"],
    [40, "Fine"],
    [41, "Watch"],
    [60, "Watch"],
    [61, "Review"],
    [100, "Review"],
  ])("%i is %s", (score, word) => expect(riskOf(score)[1]).toBe(word));

  it("says the reasons in the order of their weight", () => {
    expect(reasonWords(["other_user", "off_hours", "new_app"])).toBe(
      "Possible other user, off-hours work, unusual app",
    );
    expect(reasonWords(["steady_input", "productivity"])).toBe("Suspicious input, productivity drop");
    expect(reasonWords([])).toBe("");
  });
});

describe('the alert "Possible other user"', () => {
  it("says what was unlike them, and is urgent", () => {
    const alert = { type: "possible_other_user", at: "2026-12-21T13:10:00Z", detail: { ...typing, ...hours } };
    expect(alertText(alert, productWords)).toBe(
      "Typing 71 WPM vs usual 34 WPM; hours 19:00–22:10 vs usual 09:30–18:30",
    );
    expect(isUrgent("possible_other_user")).toBe(true);
    expect(firesWhen({ type: "possible_other_user", limit: null }, 60, productWords)).toBe(
      "Typing, clicks or hours far from last 30 days",
    );
  });
});
