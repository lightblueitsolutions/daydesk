import { describe, expect, it, vi } from "vitest";
import { cutPart, type Entry, type Reached, type Step } from "@/modules/export/cut";
import { filesOf, listFiles, reportFiles, type FileRow } from "@/modules/export/steps";
import { cleanName, partName, sizeWords } from "@/modules/export/export";

async function* each<T>(all: Iterable<T>) {
  yield* all;
}
const read = async (parts: AsyncIterable<string | Uint8Array>) => {
  let text = "";
  for await (const part of parts) text += typeof part === "string" ? part : Buffer.from(part).toString();
  return text;
};
const all = async <T>(some: AsyncIterable<T>) => {
  const found: T[] = [];
  for await (const one of some) found.push(one);
  return found;
};

describe("cutting an export into parts", () => {
  const letters = (name: string, many: number): Step => ({
    name,
    async *entries(after) {
      for (let n = Number(after ?? 0) + 1; n <= many; n++)
        yield { name: `${name}/${n}`, parts: each(["12345"]), bytes: 5, after: n } satisfies Entry;
    },
  });
  const steps = [letters("a", 3), letters("b", 0), letters("c", 4)];
  const roomy = { bytes: 1e9, files: 1e9, goOn: () => true };
  const make = async (reached: Reached | null, may: Partial<typeof roomy>, from = steps, missing: string[] = []) => {
    const part = cutPart(from, reached, { ...roomy, ...may }, missing);
    const names: string[] = [];
    for await (const one of part.entries) {
      await read(one.parts);
      names.push(one.name);
    }
    return { names, reached: part.reached() };
  };
  const everything = ["a/1", "a/2", "a/3", "c/1", "c/2", "c/3", "c/4"];

  it("puts everything in one part when it fits", async () => {
    expect(await make(null, {})).toEqual({ names: everything, reached: null });
  });

  it.each([
    ["files", { files: 2 }, [2, 2, 2, 1]],
    ["files, up to the end of a folder", { files: 3 }, [3, 3, 1]],
    ["bytes", { bytes: 12 }, [2, 2, 2, 1]],
    ["bytes, with one file that is larger than a part", { bytes: 1 }, [1, 1, 1, 1, 1, 1, 1]],
    ["time", { goOn: () => false }, [1, 1, 1, 1, 1, 1, 1]],
  ])("has each file once when it is cut by %s", async (_, may, sizes) => {
    const parts: string[][] = [];
    for (let reached: Reached | null = null; ;) {
      const made = await make(reached, may);
      parts.push(made.names);
      // As the database keeps it.
      reached = JSON.parse(JSON.stringify(made.reached));
      if (!reached) break;
    }
    expect(parts.map((part) => part.length)).toEqual(sizes);
    expect(parts.flat()).toEqual(everything);
  });

  it("makes no empty part after the last file", async () => {
    expect((await make(null, { files: 7 })).reached).toBeNull();
  });

  it("keeps a screenshot's text beside it", async () => {
    const pair: Step = {
      name: "p",
      entries: () =>
        each<Entry>([
          { name: "1.webp", parts: each(["x"]), bytes: 1, after: 1 },
          { name: "1.txt", parts: each(["x"]), bytes: 1, after: 1, stays: true },
          { name: "2.webp", parts: each(["x"]), bytes: 1, after: 2 },
        ]),
    };
    expect(await make(null, { files: 1 }, [pair])).toEqual({
      names: ["1.webp", "1.txt"],
      reached: { step: "p", after: 1 },
    });
  });

  it("gives two files with one name different names, also when only the capitals differ", async () => {
    const same: Step = {
      name: "s",
      entries: () =>
        each<Entry>(["a.pdf", "A.pdf", "a", "a"].map((name) => ({ name, parts: each([]), bytes: 0, after: name }))),
    };
    expect((await make(null, {}, [same])).names).toEqual(["a.pdf", "A (2).pdf", "a", "a (2)"]);
  });

  it("says which files were gone from the store", async () => {
    const part = cutPart(steps, null, roomy, ["Screenshots/x.webp"]);
    const found: Record<string, string> = {};
    for await (const one of part.entries) found[one.name] = await read(one.parts);
    expect(found["Files that are missing.txt"]).toContain("Screenshots/x.webp");
    expect((await make(null, {})).names).not.toContain("Files that are missing.txt");
  });

  it("doesn't start again from the beginning when it doesn't know where it was", async () => {
    await expect(make({ step: "gone", after: 1 }, {})).rejects.toThrow("gone");
  });
});

describe("the reports of an export", () => {
  const days = { from: "2024-11-10", to: "2026-12-22" };
  const files = async (name: "worked" | "devices", counts: Record<string, number>, after?: unknown) => {
    const asked: string[] = [];
    const step = reportFiles(name, "Worked and idle time", days, {
      count: async (from, to) => {
        asked.push(`${from} ${to}`);
        const own = counts[from.slice(0, 7)];
        return from.slice(0, 7) === to.slice(0, 7) ? (own ?? 0) : (counts[from.slice(0, 4)] ?? 0);
      },
      file: (from, to) => each([`${from} ${to}`]),
    });
    const made: Record<string, string> = {};
    let last: unknown;
    for await (const one of step.entries(after)) {
      made[one.name] = await read(one.parts);
      last = one.after;
    }
    return { made, asked, last };
  };

  it("are year by year, without the years that have nothing", async () => {
    const { made } = await files("worked", { 2024: 5, 2026: 7 });
    expect(made).toEqual({
      "Reports/Worked and idle time 2024.xlsx": "2024-11-10 2024-12-31",
      "Reports/Worked and idle time 2026.xlsx": "2026-01-01 2026-12-22",
    });
  });

  it("have the newest year even when it is empty, so that the file is there", async () => {
    expect((await files("worked", {})).made).toEqual({
      "Reports/Worked and idle time 2026.xlsx": "2026-01-01 2026-12-22",
    });
  });

  it("are month by month in a year with very many rows, and go on after the month that was reached", async () => {
    const counts = { 2026: 900_000, "2026-03": 80_000, "2026-05": 90_000, "2026-12": 1 };
    const { made } = await files("worked", counts);
    expect(made).toEqual({
      "Reports/Worked and idle time 2026-03.xlsx": "2026-03-01 2026-03-31",
      "Reports/Worked and idle time 2026-05.xlsx": "2026-05-01 2026-05-31",
      "Reports/Worked and idle time 2026-12.xlsx": "2026-12-01 2026-12-22",
    });
    const rest = await files("worked", counts, { to: "2026-03-31", monthly: true });
    expect(Object.keys(rest.made)).toEqual([
      "Reports/Worked and idle time 2026-05.xlsx",
      "Reports/Worked and idle time 2026-12.xlsx",
    ]);
    expect((await files("worked", counts, rest.last)).made).toEqual({});
  });

  it("about today only come once", async () => {
    expect((await files("devices", { 2024: 3, 2025: 3, 2026: 3 })).made).toEqual({
      "Reports/Worked and idle time.xlsx": "2026-01-01 2026-12-22",
    });
  });
});

describe("the lists of an export", () => {
  const list = (many: number, most = 4) =>
    listFiles(
      { list: "audit", file: "Records/Audit trail", columns: [{ head: "At" }] },
      {
        rows: async (after: unknown) => {
          const from = Number((after as { at: number } | null)?.at ?? 0);
          const rows = Array.from({ length: Math.min(2, many - from) }, (_, n) => [from + n + 1]);
          return { rows, after: rows.length ? { at: from + rows.length } : null };
        },
        file: (_, rows) =>
          (async function* () {
            for await (const row of rows) yield `${row.map(({ words }) => words).join()};`;
          })(),
      },
      most,
    );
  it("go on in another file when one has very many rows", async () => {
    const made: [string, string, unknown][] = [];
    for await (const one of list(5).entries(undefined)) made.push([one.name, await read(one.parts), one.after]);
    expect(made).toEqual([
      ["Records/Audit trail.xlsx", "1;2;3;4;", { file: 1, at: { at: 4 } }],
      ["Records/Audit trail 2.xlsx", "5;", { file: 2, at: { at: 5 } }],
    ]);
  });
  const names = async (step: Step, after?: unknown) => {
    const found: string[] = [];
    for await (const one of step.entries(after)) {
      await read(one.parts);
      found.push(one.name);
    }
    return found;
  };
  it("don't end with an empty file, but an empty list has one", async () => {
    expect(await names(list(4))).toHaveLength(1);
    expect(await names(list(0))).toEqual(["Records/Audit trail.xlsx"]);
    expect(await names(list(4), { file: 1, at: { at: 4 } })).toEqual([]);
  });
});

describe("the files of an export", () => {
  const rows: FileRow[] = [
    { path: "c/1.webp", name: "Screenshots/2026-12-21/DEV-001/09-00-00 screen 1", bytes: 3, text: "Invoice", key: 1 },
    { path: "c/2.webp", name: "Screenshots/2026-12-21/DEV-001/09-05-00 screen 1", bytes: 3, text: null, key: 2 },
    { path: "c/3.mp4", name: "Recordings/REC-1", bytes: 50_000_000, key: 3 },
    { path: "c/4", name: "Work data/Files/T-1/", file: "../a:b.pdf", nth: 0, bytes: 3, key: 4 },
    { path: "c/5", name: "Work data/Files/T-1/", file: "a.pdf", nth: 1, bytes: 3, key: 5 },
  ];
  const source = (gone: string[] = []) => ({
    page: vi.fn(async (after: unknown, most: number) =>
      rows.filter(({ key }) => Number(key) > Number(after ?? 0)).slice(0, most),
    ),
    small: vi.fn(async (path: string) => (gone.includes(path) ? undefined : Buffer.from(path))),
    large: vi.fn(async (path: string) => (gone.includes(path) ? undefined : each([Buffer.from(path)]))),
  });

  it("have a name for people, with the kind of the file and its text beside it", async () => {
    const from = source();
    const made: Record<string, string> = {};
    for await (const one of filesOf("x", from, []).entries(undefined)) made[one.name] = await read(one.parts);
    expect(made).toEqual({
      "Screenshots/2026-12-21/DEV-001/09-00-00 screen 1.webp": "c/1.webp",
      "Screenshots/2026-12-21/DEV-001/09-00-00 screen 1.txt": "Invoice",
      "Screenshots/2026-12-21/DEV-001/09-05-00 screen 1.webp": "c/2.webp",
      "Recordings/REC-1.mp4": "c/3.mp4",
      "Work data/Files/T-1/.._a_b.pdf": "c/4",
      "Work data/Files/T-1/a (2).pdf": "c/5",
    });
    expect(from.large.mock.calls).toEqual([["c/3.mp4"]]);
  });

  it("go on after the last one, page after page", async () => {
    const names = async (after: unknown) =>
      (await all(filesOf("x", source(), [], 2).entries(after))).map(({ after }) => after);
    expect(await names(undefined)).toEqual([1, 1, 2, 3, 4, 5]);
    expect(await names(3)).toEqual([4, 5]);
    expect(await names(5)).toEqual([]);
  });

  it("are named when they are gone from the store", async () => {
    const missing: string[] = [];
    const step = filesOf("x", source(["c/2.webp", "c/3.mp4"]), missing);
    expect(await all(step.entries(undefined))).toHaveLength(4);
    expect(missing).toEqual(["Screenshots/2026-12-21/DEV-001/09-05-00 screen 1.webp", "Recordings/REC-1.mp4"]);
  });

  it("stop the part when the store doesn't answer", async () => {
    const from = { ...source(), small: async () => Promise.reject(new Error("The file store answered 500")) };
    await expect(all(filesOf("x", from, []).entries(undefined))).rejects.toThrow("answered 500");
  });
});

describe("names and sizes", () => {
  it.each([
    ["../../etc/passwd", ".._.._etc_passwd"],
    ["a\\b:c*?.pdf", "a_b_c__.pdf"],
    ["name. ", "name"],
    ["..", "file"],
    ["con\u0000trol.txt", "con_trol.txt"],
    [`${"x".repeat(300)}.pdf`, `${"x".repeat(116)}.pdf`],
    ["चित्र.png", "चित्र.png"],
  ])("cleans %j", (given, clean) => expect(cleanName(given)).toBe(clean));

  it("names a part as the prototype does", () => {
    expect(partName("Demo Exports", "2026-12-22", 1)).toBe("DemoExports-export-22Dec2026-part1.zip");
    expect(partName("A/B & Co.", "2026-01-05", 12)).toBe("ABCo-export-5Jan2026-part12.zip");
    expect(partName("***", "2026-01-05", 1)).toBe("DayDesk-export-5Jan2026-part1.zip");
  });

  it.each([
    [0, "Less than 1 MB · 1 part"],
    [4_200_000, "5 MB · 1 part"],
    [182_000_000_000, "182 GB · 52 parts"],
    [3_600_000_000, "3.6 GB · 2 parts"],
    [null, "Too large to work out here"],
  ])("says how large it is about: %s", (bytes, words) => expect(sizeWords(bytes)).toBe(words));
});
