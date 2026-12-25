import type { Cell } from "@/lib/files/cell";
import { daysAfter } from "@/modules/activity/day";
import type { ReportName } from "@/modules/reports/reports";
import type { Entry, Step } from "./cut";
import { cleanName, numbered } from "./export";

type Bytes = AsyncIterable<string | Uint8Array>;

// --------------------------------------------------------------------------------------------------------------- reports

/** Reports about today. Their days change nothing, so an export has them once. */
const aboutToday: ReportName[] = ["devices", "budgets"];
/** A year with more rows than this goes month by month, so that no file takes long to make. */
const MANY = 200_000;

type ReportSource = {
  /** How many rows it has in these days. */
  count: (from: string, to: string) => Promise<number>;
  file: (from: string, to: string) => Bytes;
};
type AfterReport = { to: string; monthly?: boolean };

const endOfYear = (day: string) => `${day.slice(0, 4)}-12-31`;
const endOfMonth = (day: string) => {
  const [year, month] = day.split("-").map(Number);
  return new Date(Date.UTC(year!, month!, 0)).toISOString().slice(0, 10);
};

/** One standard report as Excel files, year by year. Years without a row are left out, but the newest is always there. */
export function reportFiles(
  name: ReportName,
  title: string,
  days: { from: string; to: string },
  source: ReportSource,
): Step {
  const excel = (period: string, from: string, to: string, monthly?: boolean): Entry => ({
    name: `Reports/${cleanName(title)}${period && ` ${period}`}.xlsx`,
    parts: source.file(from, to),
    packed: true,
    bytes: 0,
    after: { to, monthly } satisfies AfterReport,
  });
  const last = (day: string) => (day < days.to ? day : days.to);
  return {
    name: `report ${name}`,
    async *entries(after) {
      const reached = after as AfterReport | undefined;
      const newest = `${days.to.slice(0, 4)}-01-01`;
      if (aboutToday.includes(name)) {
        if (!reached) yield excel("", newest > days.from ? newest : days.from, days.to);
        return;
      }
      let from = reached ? daysAfter(reached.to, 1) : days.from;
      let monthly = reached?.monthly && from.slice(5) !== "01-01";
      while (from <= days.to) {
        const year = last(endOfYear(from));
        const rows = monthly ? Infinity : await source.count(from, year);
        if (rows <= MANY) {
          if (rows || year === days.to) yield excel(from.slice(0, 4), from, year);
          from = daysAfter(year, 1);
          continue;
        }
        while (from <= year) {
          const month = last(endOfMonth(from));
          if ((await source.count(from, month)) || month === days.to) yield excel(from.slice(0, 7), from, month, true);
          from = daysAfter(month, 1);
        }
        monthly = false;
      }
    },
  };
}

// ----------------------------------------------------------------------------------------------------------------- lists

export type ListAbout = {
  list: string;
  /** The folder and the name of its file. */
  file: string;
  columns: { head: string; width?: number; /** A name of the database, such as in_progress. */ code?: boolean }[];
};
type ListSource = {
  rows: (after: unknown) => Promise<{ rows: unknown[][]; after: unknown }>;
  file: (about: ListAbout, rows: AsyncIterable<Cell[]>) => Bytes;
};
type AfterList = { file: number; at: unknown };

function cellOf(value: unknown, code?: boolean): Cell {
  if (value == null) return { words: "" };
  if (typeof value === "number") return { words: String(value), value };
  if (typeof value === "boolean") return { words: value ? "Yes" : "No" };
  const words = String(value);
  return { words: code ? words.charAt(0).toUpperCase() + words.slice(1).replaceAll("_", " ") : words };
}

/** Everything that a company has of one kind, as Excel. Very many rows go on in another file. */
export function listFiles(about: ListAbout, source: ListSource, most = 300_000): Step {
  return {
    name: `list ${about.list}`,
    async *entries(after) {
      const reached = after as AfterList | undefined;
      let next = await source.rows(reached?.at ?? null);
      for (let file = (reached?.file ?? 0) + 1; next.rows.length || file === 1; file++) {
        const place: AfterList = { file, at: null };
        const cells = async function* () {
          for (let given = 0; next.rows.length && given < most; next = await source.rows(next.after)) {
            for (const row of next.rows) yield row.map((value, column) => cellOf(value, about.columns[column]?.code));
            given += next.rows.length;
            place.at = next.after;
          }
        };
        yield {
          name: `${about.file}${file > 1 ? ` ${file}` : ""}.xlsx`,
          parts: source.file(about, cells()),
          packed: true,
          bytes: 0,
          after: place,
        };
      }
    },
  };
}

// ----------------------------------------------------------------------------------------------------------------- files

/** A file as the database tells of it. */
export type FileRow = {
  path: string;
  /** Where it goes, without its kind. Of a file that somebody added it is only the folder. */
  name: string;
  /** What that person called it, and how many of one name were there before. */
  file?: string;
  nth?: number;
  bytes: number;
  /** What was read on it. */
  text?: string | null;
  key: unknown;
};
type FileSource = {
  page: (after: unknown, most: number) => Promise<FileRow[]>;
  /** Nothing when it is gone from the store. */
  small: (path: string) => Promise<Uint8Array | undefined>;
  large: (path: string) => Promise<Bytes | undefined>;
};

/** Files up to this size are fetched whole, a few ahead. Others go straight through, so that they never stand in memory. */
const SMALL = 4_000_000;
const AHEAD = 24;

const nameOf = ({ path, name, file, nth = 0 }: FileRow) => {
  if (file === undefined) return name + (/\.\w+$/.exec(path)?.[0] ?? "");
  const clean = cleanName(file);
  return name + (nth ? numbered(clean, nth + 1) : clean);
};
async function* one<T>(value: T) {
  yield value;
}

/** Files from the store, in the database's order. `missing` gets the names of those that are gone. */
export function filesOf(kind: string, source: FileSource, missing: string[], pageSize = 500): Step {
  type Coming = { row: FileRow; whole?: Promise<Uint8Array | undefined> };
  async function* coming(after: unknown): AsyncGenerator<Coming> {
    for (let from: unknown = after ?? null; ;) {
      const rows = await source.page(from, pageSize);
      for (const row of rows) {
        const whole = row.bytes <= SMALL ? source.small(row.path) : undefined;
        // It is looked at in its turn. Until then nobody waits for it.
        whole?.catch(() => undefined);
        yield { row, whole };
      }
      if (rows.length < pageSize) return;
      from = rows.at(-1)!.key;
    }
  }
  return {
    name: `files ${kind}`,
    async *entries(after) {
      const ahead: Coming[] = [];
      const more = coming(after);
      for (let ended = false; ;) {
        while (!ended && ahead.length < AHEAD) {
          const next = await more.next();
          if (next.done) ended = true;
          else ahead.push(next.value);
        }
        const now = ahead.shift();
        if (!now) return;
        const { row, whole } = now;
        const name = nameOf(row);
        const small = await whole;
        const parts = whole ? small && one(small) : await source.large(row.path);
        if (!parts) {
          missing.push(name);
          continue;
        }
        yield { name, parts, packed: true, bytes: row.bytes, after: row.key };
        if (row.text)
          yield {
            name: name.replace(/\.\w+$/, ".txt"),
            parts: one(row.text),
            bytes: row.text.length,
            after: row.key,
            stays: true,
          };
      }
    },
  };
}
