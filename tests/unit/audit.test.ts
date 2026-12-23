import { expect, test } from "vitest";
import { asCsv, detailOf } from "../../src/modules/audit/entry";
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
        before: { "screenshots.view": false, "pcs.manage": true },
        after: { "screenshots.view": true, "pcs.manage": false },
      }),
      productWords,
    ),
  ).toBe("Manager · Screenshots, day replay, timeline: off → on · PC list (view / edit), E: on → off");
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

test("the file opens in Excel and never runs what someone typed", () => {
  const file = asCsv([
    ["When", "Who"],
    ["22 Dec", '=1+1,"x"'],
    ["-2", "@a"],
    ["+91", "plain"],
  ]);
  expect(file).toBe('\uFEFFWhen,Who\r\n22 Dec,"\'=1+1,""x"""\r\n\'-2,\'@a\r\n\'+91,plain\r\n');
});
