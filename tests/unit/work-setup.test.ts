import { describe, expect, it } from "vitest";
import { boardsTyped, orgTree, repeatFromHistory, repeatWords, type OrgNode } from "@/modules/work/setup";
import { change } from "@/modules/work/work";
import { ownWords } from "@/modules/words/words";

describe("how a task repeats", () => {
  it("is said in words", () => {
    const words = (repeats: Parameters<typeof repeatWords>[0]["repeats"], on_day = 1, every_days = 7) =>
      repeatWords({ repeats, on_day, every_days });
    expect(words("daily")).toBe("Daily");
    expect(words("weekly")).toBe("Weekly");
    expect(words("monthly")).toBe("Monthly, on day 1");
    expect(words("yearly")).toBe("Yearly");
    expect(words("after_done")).toBe("Every 7 days after completion");
    expect(words("after_done", 1, 1)).toBe("Every day after completion");
    expect(repeatFromHistory("monthly 3")).toBe("Monthly, on day 3");
    expect(repeatFromHistory("daily")).toBe("Daily");
  });
});

describe("the history of a task", () => {
  it("says what happened to its checklist, its own fields and what it waits for", () => {
    const words = ownWords([]);
    const said = (field: string, was: string | null, now_is: string | null) =>
      change({ field, was, now_is }, words, "2026-12-22");
    expect(said("checklist", null, "Shelf 1")).toBe('added "Shelf 1" to the checklist');
    expect(said("checklist", "Shelf 1", null)).toBe('removed "Shelf 1" from the checklist');
    expect(said("checklist", "Shelf 1", "done")).toBe('ticked "Shelf 1"');
    expect(said("checklist", "Shelf 1", "open")).toBe('unticked "Shelf 1"');
    expect(said("own_field", "Port: —", "Port: Kochi")).toBe("changed Port — → Kochi");
    expect(said("recurring", null, "after_done 7")).toBe("changed repeats — → Every 7 days after completion");
    expect(said("blocked_by", null, "P001-TSK-002")).toBe("made it wait for P001-TSK-002");
    expect(said("blocked_by", "P001-TSK-002", null)).toBe("no longer waits for P001-TSK-002");
    // Nothing stands there when the person may not see it.
    expect(said("blocked_by", null, "")).toBe("made it wait for another task");
    expect(said("blocked_by", "", null)).toBe("no longer waits for another task");
    expect(said("feedback", null, "4")).toBe("gave it 4 of 5");
  });
});

describe("the org chart", () => {
  it("puts people under their manager, and those without one on top", () => {
    const person = (id: string, manager: string | null = null) => ({ id, name: id, title: null, manager });
    const tree = orgTree([person("c", "b"), person("a"), person("b", "a"), person("d", "gone")]);
    expect(tree.map(({ id }) => id)).toEqual(["a", "d"]);
    expect(tree[0]!.reports[0]).toMatchObject({ id: "b", reports: [{ id: "c", reports: [] }] });
  });

  it("shows everyone once, also when people report to each other", () => {
    const person = (id: string, manager: string | null = null) => ({ id, name: id, title: null, manager });
    const all = (nodes: OrgNode[]): string[] => nodes.flatMap((node) => [node.id, ...all(node.reports)]);
    const people = [person("x"), person("a", "b"), person("b", "a"), person("c", "b"), person("self", "self")];
    const tree = orgTree(people);
    expect(tree.map(({ id }) => id)).toEqual(["x", "a", "self"]);
    expect(all(tree).toSorted()).toEqual(["a", "b", "c", "self", "x"]);
  });
});

describe("what the template editor holds", () => {
  const line = { title: "Call", type_id: "t", hours: "1.5", starts_after: "", due_after: "2", job: " Clerk " };
  const board = (...tasks: Partial<typeof line>[]) => ({
    name: "Main",
    tasks: tasks.map((one) => ({ ...line, ...one })),
  });

  it("is sent as minutes and days", () => {
    expect(boardsTyped([board({})], "subtask")).toEqual({
      boards: [
        {
          name: "Main",
          tasks: [{ title: "Call", type_id: "t", estimate_min: 90, starts_after: null, due_after: 2, job: "Clerk" }],
        },
      ],
    });
  });

  it("is refused with the line that doesn't fit", () => {
    const problem = (...tasks: Partial<typeof line>[]) => boardsTyped([board({}, ...tasks)], "subtask").problem;
    expect(problem({ title: " " })).toBe("Main, line 2: enter a title.");
    expect(problem({ hours: "many" })).toBe("Main, line 2: enter hours, such as 2 or 1.5.");
    expect(problem({ due_after: "soon" })).toBe("Main, line 2: enter whole days from 0 to 3650.");
    expect(problem({ starts_after: "4000" })).toBe("Main, line 2: enter whole days from 0 to 3650.");
    expect(problem({ starts_after: "3" })).toBe("Main, line 2: it is due before it starts.");
    expect(problem({ type_id: "subtask" })).toBeUndefined();
    expect(boardsTyped([board({ type_id: "subtask" })], "subtask").problem).toBe(
      "Main, line 1: a subtask needs something above it to belong to.",
    );
    expect(boardsTyped([{ name: " ", tasks: [] }], "subtask").problem).toBe(
      "Give each board a name of up to 60 letters.",
    );
  });
});
