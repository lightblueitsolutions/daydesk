import { describe, expect, it } from "vitest";
import {
  alertName,
  alertText,
  firesWhen,
  isUrgent,
  limitBox,
  sentWords,
  type AlertRule,
} from "@/modules/alerts/alerts";
import { noticeWords, type BellNotice } from "@/modules/notices/bell";
import { ownWords, productWords } from "@/modules/words/words";

const say = (alert: object) =>
  alertText({ at: "2026-12-21T04:22:00Z", zone: "Asia/Kolkata", ...alert } as never, productWords);

describe("an alert in words", () => {
  it.each([
    [
      {
        type: "late_login",
        detail: { first_at: "2026-12-21T04:22:00Z", shift_from: "2026-12-21T04:00:00Z", grace: 15 },
      },
      "First activity 09:52, shift starts 09:30 (grace 15 min)",
    ],
    [
      {
        type: "late_login",
        detail: { first_at: "2026-12-21T05:11:00Z", shift_from: "2026-12-21T04:30:00Z", grace: 0 },
      },
      "First activity 10:41, shift starts 10:00",
    ],
    [{ type: "long_idle", detail: { minutes: 38, limit: 30 } }, "Idle for 38 minutes (limit 30)"],
    [
      { type: "unproductive_apps", detail: { minutes: 30, limit: 20, name: "youtube.com" } },
      "30 minutes in unproductive apps (limit 20), most of them in youtube.com",
    ],
    [{ type: "unproductive_apps", detail: { minutes: 30, limit: 20 } }, "30 minutes in unproductive apps (limit 20)"],
    [
      {
        type: "device_silent",
        device: "DEV-012",
        at: "2026-12-19T13:37:00Z",
        detail: { since: "2026-12-19T13:22:00Z", limit: 15 },
      },
      "No contact from DEV-012 since 18:52",
    ],
    [
      {
        type: "device_silent",
        device: "DEV-012",
        at: "2026-12-21T04:15:00Z",
        detail: { since: "2026-12-19T13:22:00Z", limit: 15 },
      },
      "No contact from DEV-012 since 19 Dec 2026, 18:52",
    ],
    [{ type: "over_budget", project: "P001", detail: { by: "hours", percent: 80 } }, "P001 has used 80% of its hours"],
    [{ type: "over_budget", project: "P001", detail: { by: "money", percent: 100 } }, "P001 has used all of its money"],
    // From before the percentage could be chosen.
    [{ type: "over_budget", detail: { by: "hours" } }, "A project has used all of its hours"],
  ])("%o", (alert, words) => expect(say(alert)).toBe(words));

  it("has the limit in the name of a silent device", () => {
    expect(alertName("device_silent", productWords, 15)).toBe("Device silent 15 minutes");
    expect(alertName("device_silent", productWords)).toBe("Device silent");
    expect(alertName("long_idle", productWords, 30)).toBe("Long idle");
  });

  it("is urgent when something is wrong with a device", () => {
    expect(["failed_signins", "tamper", "device_silent", "uninstall"].every(isUrgent)).toBe(true);
    expect(["late_login", "unmatched_account", "over_budget", "seat_waiting", "new_one"].some(isUrgent)).toBe(false);
  });

  it("says how it was sent", () => {
    expect(sentWords("instant")).toBe("Instant email + in-app");
    expect(sentWords("digest")).toBe("In-app now, email in the 18:00 daily digest");
  });
});

describe("an alert rule in words", () => {
  const rule = (type: string, limit: number | null = null) => ({ type, limit }) as AlertRule;
  it.each([
    [rule("late_login"), "Shift start + the grace of the shift"],
    [rule("long_idle", 45), "Idle more than 45 min"],
    [rule("unproductive_apps", 20), "More than 20 min a day"],
    [rule("failed_signins", 3), "3 in 10 min (one-person and multi-user devices)"],
    [rule("tamper"), "Program stopped (one alert per 10 min)"],
    [rule("device_silent", 15), "No contact for 15 min in work hours"],
    [rule("unmatched_account"), "New account on a Company-owned multi-user device"],
    [rule("over_break"), "Break longer than policy"],
    [rule("over_private"), "More than 60 min a day"],
    [rule("uninstall"), "Every attempt"],
    [rule("over_estimate", 10), "Tracked time passes estimate by 10%"],
    [rule("over_budget", 100), "Project budget used 100%"],
  ])("%o", (one, words) => expect(firesWhen(one, 60, productWords)).toBe(words));

  it("uses the company's own word for a project", () => {
    const words = ownWords([{ word: "project", singular: "Job", plural: "Jobs" }]);
    expect(firesWhen(rule("over_budget", 90), 60, words)).toBe("Job budget used 90%");
  });

  it("has a box for each limit that is set here", () => {
    expect(limitBox("long_idle")).toBe("Idle for more than, in minutes");
    expect(limitBox("over_budget")).toBe("Budget used, in percent");
    expect(limitBox("over_break")).toBeUndefined();
  });
});

describe("the bell", () => {
  const said = (event: string, facts: object) => {
    const notice = noticeWords(
      { id: "1", at: "2026-12-21T04:22:00Z", event, facts: facts as BellNotice["facts"], link: "/", seen: false },
      { timeZone: "Asia/Kolkata", now: new Date("2026-12-22T10:00:00Z"), words: productWords },
    );
    return notice && [notice.title, notice.detail];
  };
  const idle = {
    type: "long_idle",
    at: "2026-12-21T04:22:00Z",
    who: "Karthik Iyer",
    detail: { minutes: 38, limit: 30 },
  };
  it.each([
    ["my_alert", idle, ["Your alert: Long idle", "Idle for 38 minutes (limit 30)"]],
    ["dispute_opened", { ...idle, comment: "At the bank" }, ["Dispute from Karthik Iyer: Long idle", '"At the bank"']],
    [
      "dispute_decided",
      { ...idle, state: "accepted" },
      ["Your dispute was accepted", "Long idle · Idle for 38 minutes (limit 30)"],
    ],
    [
      "dispute_decided",
      { ...idle, state: "rejected" },
      ["Your dispute was rejected", "Long idle · Idle for 38 minutes (limit 30)"],
    ],
    [
      "over_budget",
      { code: "P001", name: "Website", budget_min: 600, budget_amount: null, currency: "INR", percent: 80 },
      ["Project near its budget: P001", "Website · 80% of 10h is used"],
    ],
    [
      "over_budget",
      { code: "P001", name: "Website", budget_min: 600, budget_amount: null, currency: "INR" },
      ["Project over its budget: P001", "Website · all of 10h is used"],
    ],
  ])("knows %s", (event, facts, words) => expect(said(event, facts)).toEqual(words));
});
