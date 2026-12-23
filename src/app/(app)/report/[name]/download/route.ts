import { Readable } from "node:stream";
import type { NextRequest } from "next/server";
import { asPerson, DatabaseRefusal, run } from "@/lib/database/clients";
import { getPeople, getPersonDay } from "@/modules/activity/data";
import { chosenDay, dateIn, dayLabel, isDate, daysAfter, userNumber } from "@/modules/activity/day";
import { getMyCompany } from "@/modules/company/mine";
import type { Me } from "@/modules/me/data";
import { getSummary } from "@/modules/overview/data";
import { idOf } from "@/modules/overview/overview";
import { getReport, getScorecard } from "@/modules/reports/data";
import { atOnce, fileName, fileOf, reportTable, typeOf, type FileTable } from "@/modules/reports/file";
import { peopleColumns, personColumns, personFacts, scoreColumns, summaryColumns } from "@/modules/reports/pages";
import { inFile } from "@/modules/reports/columns";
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
import { weekOf } from "@/modules/work/reconcile";

const notFound = () => new Response("Not found", { status: 404 });

type Asked = { query: URLSearchParams; today: string; words: Words };
/** A file with its name and the days that it is about. Nothing when it isn't there for this person. */
type Ready = { table: FileTable; name: string; days: { from: string; to: string } } | undefined;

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
    const asked = { query, today: dateIn(me.time_zone), words };
    let ready: Ready;
    if (report) {
      const filters = filtersOf(Object.fromEntries(query));
      const first = await getReport(report, filters, 1, atOnce);
      if (first.large) return new Response(tooLarge, { status: 413 });
      // The days as they are now: at midnight the usual ones move on.
      const same = { ...filters, from: first.from, to: first.to };
      ready = {
        table: reportTable(report, first, words, (next) => getReport(report, same, next, atOnce)),
        name: aboutReports(ownWords([]))[report][0].toLowerCase().replaceAll(" ", "-"),
        days: first,
      };
    } else ready = await fromPage[page!](asked);
    if (!ready) return notFound();
    const chosen = Object.fromEntries([...query].filter(([key]) => key !== "format"));
    await run(await asPerson(), "report_downloaded", { report: report ?? page, filters: chosen, format });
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
        first: first.rows,
        more: async (page) => (await getSummary(day, team, page)).rows,
      },
      name: "daily-summary",
      days: { from: day, to: day },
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
        first: first.people,
        more: async (page) => (await getPeople(day, find, page)).people,
      },
      name: "people-activity",
      days: { from: day, to: day },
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
        first: rows,
      },
      name: `activity-${number}`,
      days: { from: day, to: day },
    };
  },
  async scorecard({ query, words }) {
    const asked = query.get("week");
    const first = await getScorecard(isDate(asked) ? weekOf(asked) : undefined, 1, atOnce);
    const days = { from: first.week, to: daysAfter(first.week, 6) };
    return {
      table: {
        title: "Weekly scorecard",
        lines: [periodWords(days)],
        columns: inFile(scoreColumns(words)),
        found: first.found,
        first: first.rows,
        more: async (page) => (await getScorecard(first.week, page, atOnce)).rows,
      },
      name: "weekly-scorecard",
      days,
    };
  },
};
