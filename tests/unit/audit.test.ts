import { expect, test } from "vitest";
import { detailOf } from "../../src/modules/audit/entry";
import { ownWords, productWords } from "../../src/modules/words/words";

const entry = (changes: Partial<Parameters<typeof detailOf>[0]>) => ({
  detail: null,
  before: null,
  after: null,
  ...changes,
});

test("an entry says what changed, in words", () => {
  expect(detailOf(entry({ detail: "Night desk" }), productWords)).toBe("Night desk");
  expect(
    detailOf(
      entry({
        detail: "Meera Pillai",
        before: { mode: null, is_monitored: true, teams: ["Sales"], area: "Head Office › Sales" },
        after: { mode: "background", is_monitored: false, teams: [], area: "Port Office › Dispatch" },
      }),
      productWords,
    ),
  ).toBe(
    "Meera Pillai · Mode: from role → Background · Monitored: yes → no · Teams: Sales → none · Area: Head Office › Sales → Port Office › Dispatch",
  );
});

test("rights have the names of Role Master, contact details stay out, and the customer's words are used", () => {
  expect(
    detailOf(
      entry({
        detail: "Manager",
        before: { "screenshots.view": false, "devices.manage": true },
        after: { "screenshots.view": true, "devices.manage": false },
      }),
      productWords,
    ),
  ).toBe("Manager · Screenshots, day replay, timeline: off → on · Device list (view / edit), E: on → off");
  expect(detailOf(entry({ before: { email: "changed" }, after: { email: "changed" } }), productWords)).toBe(
    "Email changed",
  );
  const words = ownWords([{ word: "team", singular: "Crew", plural: "Crews" }]);
  expect(detailOf(entry({ before: { teams: [] }, after: { teams: ["Night"] } }), words)).toBe("Crews: none → Night");
});

test("what is only added or only removed shows without an arrow", () => {
  expect(detailOf(entry({ detail: "Asha", after: { username: "asha.v", has_work_login: true } }), productWords)).toBe(
    "Asha · Username: asha.v · Work login: yes",
  );
  expect(detailOf(entry({ after: { something_new: { a: 1 } } }), productWords)).toBe('Something new: {"a":1}');
});

test("a profile's entries and whom it is for are told in words", () => {
  expect(
    detailOf(
      entry({
        detail: "Billing",
        before: { entries: { "youtube.com": null, Tally: "neutral" }, applies_to: null },
        after: {
          entries: { "youtube.com": "unproductive", Tally: "productive" },
          applies_to: ["include team Sales", "include device DEV-004", "exclude person Asha Rao"],
          counts_from: "2026-12-01",
        },
      }),
      productWords,
    ),
  ).toBe(
    "Billing · Entries: youtube.com not on the list, Tally neutral → youtube.com unproductive, Tally productive · " +
      "Applies to: none → team Sales, DEV-004, except Asha Rao · Counts from: 2026-12-01",
  );
});

test("what was written before PCs became devices is told in the words of now", () => {
  expect(
    detailOf(
      entry({ before: { "pcs.manage": true, use: "personal" }, after: { "pcs.manage": false, use: "shared" } }),
      productWords,
    ),
  ).toBe("Device list (view / edit), E: on → off · Used by: One person → Shared");
  // Something that only begins with the same letters, and what a person typed, stay.
  expect(detailOf(entry({ after: { pcb_stock: "pcs" } }), productWords)).toBe("Pcb stock: pcs");
});
