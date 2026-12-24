import { Readable } from "node:stream";
import type { NextRequest } from "next/server";
import { asPerson, DatabaseRefusal, run } from "@/lib/database/clients";
import { kinds as aiKinds, type Entry } from "@/modules/ai/activity";
import { getActivity, noteActivityDownload } from "@/modules/ai/data";
import { isId } from "@/modules/ai/oauth";
import { getPeople, getPersonDay } from "@/modules/activity/data";
import { chosenDay, dateIn, dayLabel, isDate, daysAfter, userNumber } from "@/modules/activity/day";
import { getEntries, noteDownload } from "@/modules/audit/data";
import { isKind, kinds, type EntryRow } from "@/modules/audit/entry";
import { getMyCompany } from "@/modules/company/mine";
import type { Me } from "@/modules/me/data";
import { getSummary } from "@/modules/overview/data";
import { idOf } from "@/modules/overview/overview";
import { grouped } from "@/lib/formats";
import { getReport, getScorecard } from "@/modules/reports/data";
import { each, fileName, fileOf, pageAfterPage, reportTable, typeOf, type FileTable } from "@/modules/reports/file";
import {
  aiColumns,
  auditColumns,
  checkColumns,
  peopleColumns,
  personColumns,
  personFacts,
  scoreColumns,
  sheetFileColumns,
  sheetsColumns,
  summaryColumns,
} from "@/modules/reports/pages";
import { inFile, type AnyColumn } from "@/modules/reports/columns";
import {
  aboutReports,
  filtersOf,
  formatOf,
  pageFiles,
  periodWords,
  reportNamed,
  tooLarge,
  type PageFile,
} from "@/modules/reports/reports";
import { failed } from "@/modules/sign-in/server";
import { ownWords, type Words } from "@/modules/words/words";
import { shownOf, shows, type CheckLine } from "@/modules/work/checks";
import { getChecks, getSheet, getSheets, getWorkMenu } from "@/modules/work/data";
import { sheetLook, sheetStates, weekOf, type SheetLine } from "@/modules/work/reconcile";

/** In seconds. A report of 100,000 rows takes a while. */
export const maxDuration = 300;

const notFound = () => new Response("Not found", { status: 404 });

type Asked = { query: URLSearchParams; me: Me; today: string; words: Words };
/** A file with its name and the days that it is about. Nothing when it isn't there for this person. */
type Ready =
  | {
      table: FileTable;
      name: string;
      days: { from: string; to: string };
      /** What the audit trail says about it. Nothing for one that was never written down. */
      asked?: Record<string, string | undefined>;
    }
  | undefined;

/** A report, or one of the lists with a page of their own, as an Excel or PDF file with the filters of the page. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const query = request.nextUrl.searchParams;
  const { name } = await params;
  const format = formatOf(query.get("format"));
  const report = reportNamed(name);
  const page = pageFiles.find((one) => one === name);
  if (!format || !(report ?? page)) return notFound();
  try {
    const [me, company] = await Promise.all([run<Me | null>(await asPerson(), "me"), getMyCompany()]);
    if (!me) return notFound();
    const words = ownWords(company.words);
    const asked = { query, me, today: dateIn(me.time_zone), words };
    let ready: Ready;
    if (report) {
      const filters = filtersOf(Object.fromEntries(query));
      const now = new Date().toISOString();
      const first = await getReport(report, filters, 1, 200);
      if (first.large) return new Response(tooLarge, { status: 413 });
      // The days as they are now: at midnight the usual ones move on.
      const same = { ...filters, from: first.from, to: first.to };
      ready = {
        table: reportTable(
          report,
          first,
          words,
          async (next, size, part) => (await getReport(report, same, next, size, part, now)).rows,
        ),
        name: aboutReports(ownWords([]))[report][0].toLowerCase().replaceAll(" ", "-"),
        days: first,
        asked: same,
      };
    } else ready = await fromPage[page!](asked);
    if (!ready) return notFound();
    // What the file holds, not what the address said.
    if (ready.asked)
      await run(await asPerson(), "report_downloaded", { report: report ?? page, filters: ready.asked, format });
    const file = fileOf(format, ready.table, { company: company.name, timeZone: me.time_zone });
    return new Response(Readable.toWeb(Readable.from(file, { objectMode: false })) as ReadableStream, {
      headers: {
        "content-type": typeOf(format),
        "content-disposition": `attachment; filename="${fileName(ready.name, ready.days, format)}"`,
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    // The session ended, the role may not see it, or a filter names something that is gone.
    if (
      error instanceof DatabaseRefusal &&
      (/^(forbidden$|not_found$|invalid: )/.test(error.code) || error.status === 401)
    )
      return notFound();
    failed(error, "");
    return new Response("Couldn't make the file. Try again.", { status: 500 });
  }
}

/** All of a list that comes in parts, until a part isn't full. */
async function allOf<Row>(atOnce: number, get: (page: number, sofar: Row[]) => Promise<Row[]>, most = Infinity) {
  const rows: Row[] = [];
  for (let page = 1, more = true; more && rows.length < most; page++) {
    const next = await get(page, rows);
    rows.push(...next);
    more = next.length === atOnce;
  }
  return rows;
}
const tableOf = (title: string, lines: string[], columns: AnyColumn[], rows: unknown[]): FileTable => ({
  title,
  lines,
  columns,
  found: rows.length,
  sample: rows,
  rows: each(rows),
});
/** It only keeps one file of the audit trail from taking a server for itself. */
const mostEntries = 200_000;

const fromPage: Record<PageFile, (asked: Asked) => Promise<Ready>> = {
  async summary({ query, today, words }) {
    const day = daysAfter(today, -1);
    const team = idOf(query.get("team"));
    const first = await getSummary(day, team, 1);
    const named = first.teams.find(({ id }) => id === team)?.name;
    return {
      table: {
        title: "Daily summary",
        lines: [dayLabel(day, today), ...(named ? [`${words.team.One}: ${named}`] : [])],
        columns: summaryColumns(words),
        found: first.people,
        sample: first.rows,
        rows: pageAfterPage(first.rows, first.people, async (page) => (await getSummary(day, team, page)).rows),
      },
      name: "daily-summary",
      days: { from: day, to: day },
      asked: { day, ...(named && { team }) },
    };
  },
  async people({ query, today, words }) {
    const day = chosenDay(query.get("day") ?? undefined, today);
    const find = (query.get("find") ?? "").slice(0, 100);
    const first = await getPeople(day, find, 1);
    return {
      table: {
        title: "People activity",
        lines: [dayLabel(day, today), ...(find ? [`Name: ${find}`] : [])],
        columns: peopleColumns(words, day === today),
        found: first.found,
        sample: first.people,
        rows: pageAfterPage(first.people, first.found, async (page) => (await getPeople(day, find, page)).people),
      },
      name: "people-activity",
      days: { from: day, to: day },
      asked: { day, ...(find && { find }) },
    };
  },
  async person({ query, today, words }) {
    const number = userNumber(query.get("person") ?? "");
    const day = chosenDay(query.get("day") ?? undefined, today);
    const person = number && (await getPersonDay(number, day));
    if (!person) return undefined;
    const { apps, more_apps } = person;
    const rest = more_apps && {
      name: `${more_apps.count} more`,
      verdict: null,
      detail: null,
      seconds: more_apps.seconds,
    };
    const rows = rest ? [...apps, rest] : apps;
    return {
      table: {
        title: `Activity ${person.name}`,
        lines: [dayLabel(day, today), ...personFacts(person, words)],
        columns: personColumns,
        found: rows.length,
        sample: rows,
        rows: each(rows),
      },
      name: `activity-${number}`,
      days: { from: day, to: day },
      asked: { day, person: number },
    };
  },
  async scorecard({ query, me, words }) {
    const asked = query.get("week");
    const first = await getScorecard(isDate(asked) ? weekOf(asked) : undefined, 1, 10_000);
    const days = { from: first.week, to: daysAfter(first.week, 6) };
    return {
      table: {
        title: "Weekly scorecard",
        lines: [periodWords(days)],
        columns: inFile(scoreColumns(words, me.modules)),
        found: first.found,
        sample: first.rows,
        rows: pageAfterPage(
          first.rows,
          first.found,
          async (page) => (await getScorecard(first.week, page, 10_000)).rows,
        ),
      },
      name: "weekly-scorecard",
      days,
      asked: { week: first.week },
    };
  },
  /** The list of a week, or the one timesheet that the page shows. */
  async "timesheet-week"({ query, today, words }) {
    if (!(await getWorkMenu())) return undefined;
    const { week, who, tab } = sheetLook(Object.fromEntries(query), today);
    const days = { from: week, to: daysAfter(week, 6) };
    const about = { name: "timesheets", days };
    if (who || tab === "mine") {
      const sheet = await getSheet(week, who);
      if (!sheet) return undefined;
      const lines = [sheet.who, `${periodWords(days)} · ${sheetStates[sheet.state][0]}`];
      return { ...about, table: tableOf("Timesheet", lines, sheetFileColumns(sheet, words.task.One), sheet.days) };
    }
    // The database works out each unsent timesheet anew, so a big company is asked for in parts.
    const size = 200;
    const first = await getSheets({ week, page: 1, size });
    if (!first) return undefined;
    const rows = await allOf<SheetLine>(size, async (page) =>
      page === 1 ? first.lines : ((await getSheets({ week, page, size }))?.lines ?? []),
    );
    return { ...about, table: tableOf("Timesheets", [periodWords(days)], sheetsColumns(week), rows) };
  },
  /** What the check found on one day, with the results that the page shows. */
  async "day-checks"({ query, me, today, words }) {
    if (!me.rights.includes("checks.view") || !(await getWorkMenu())) return undefined;
    const day = chosenDay(query.get("day") ?? undefined, today);
    const show = shownOf(query.get("show"));
    const size = 1000;
    const rows = await allOf<CheckLine>(size, async (page) => (await getChecks({ day, show, page, size })).lines);
    const lines = [dayLabel(day, today), `Show: ${shows.find(([one]) => one === show)![1]}`];
    return {
      table: tableOf(`${words.task.One} vs activity`, lines, checkColumns(words.task.One, me.time_zone), rows),
      name: "task-vs-activity", // words-ok: the name of a file
      days: { from: day, to: day },
    };
  },
  async audit({ query, me, today }) {
    const kind = query.get("kind") ?? "all";
    if (!isKind(kind) || !me.rights.includes("audit.export")) return undefined;
    const size = 1000;
    const rows = await allOf<EntryRow>(
      size,
      (_, sofar) => getEntries(kind, me.time_zone, size, sofar.at(-1)?.id),
      mostEntries,
    );
    await noteDownload(kind);
    return {
      table: tableOf(
        "Audit trail",
        [
          `Show: ${kinds.find(([one]) => one === kind)![1]}`,
          ...(rows.length < mostEntries ? [] : [`Only the newest ${grouped(mostEntries)} entries`]),
        ],
        auditColumns(me.time_zone),
        rows,
      ),
      name: "audit-trail",
      days: { from: today, to: today },
    };
  },
  /** What everyone's assistants did, for the Super Admin. */
  async "ai-activity"({ query, me, today, words }) {
    if (!me.super_admin) return undefined;
    const [show, label] = aiKinds.find(([one]) => one === query.get("show")) ?? aiKinds[0];
    const day = (name: string) => [query.get(name)].find(isDate);
    const connection = [query.get("connection")].find(isId);
    const [from, to] = [day("from"), day("to")];
    const size = 1000;
    const rows = await allOf<Entry>(
      size,
      async (page) => (await getActivity(true, { show, connection, from, to }, page, size)).rows,
      mostEntries,
    );
    await noteActivityDownload();
    return {
      table: tableOf("AI activity", [`Show: ${label}`], aiColumns(words, me.time_zone), rows),
      name: "ai-activity",
      days: { from: from ?? today, to: to ?? today },
    };
  },
};
