/**
 * Reads the errors of the live site from Sentry and opens one GitHub issue for each, so that Claude can mend them
 * (.github/workflows/sentry-poll.yml). The repository is public: an issue names the place of an error in the code, and
 * nothing that the error itself said.
 *
 *   node scripts/sentry/errors.ts open            opens the issues, and starts the mending of each new one
 *   node scripts/sentry/errors.ts show DAYDESK-12 writes what Claude needs to know about one
 *   node scripts/sentry/errors.ts kind error.json says "usual" for an error of a usual shape, else "unusual"
 *   node scripts/sentry/errors.ts quotes error.json change.patch    fails when the change repeats what an error said
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const sentry = "https://de.sentry.io/api/0";
const organisation = "light-blue-it-solutions";
export const label = "sentry-autofix";
/** So that a bad release doesn't start the mending of everything at once. */
const mostAtOnce = 3;
/** Whoever sends made-up errors gets no further than this. */
const mostOpen = 10;

type SentryError = {
  id: string;
  shortId: string;
  lastSeen: string;
  metadata: { type?: string; value?: string; filename?: string; function?: string };
};
type Frame = { filename?: string; function?: string; lineNo?: number; inApp?: boolean };
type SentryEvent = {
  entries: {
    type: string;
    data?: { values?: { type?: string; value?: string; stacktrace?: { frames?: Frame[] } }[] };
  }[];
};
export type Issue = { number: number; title: string; state: "open" | "closed"; closed_at: string | null };

/** Only the shapes of a class and of a file, so that nothing else can come along. */
const kindOf = (type = "") => (/^[A-Z][A-Za-z]{2,40}$/.test(type) ? type : "Error");
/** A file that is really there, so the name of one can't be a message either. */
function fileOf(name = "") {
  const file = /(?:^|\/)((?:src|scripts)\/[\w()[\]./-]{1,150}\.tsx?)$/.exec(name)?.[1];
  return file && !file.includes("..") && existsSync(file) ? file : undefined;
}
/** How browsers and Node say the usual mistakes of code. No words of a person, or of a stranger, fit in here. */
const usualWords = [
  /^Cannot (?:read|set) properties of (?:undefined|null)(?: \((?:reading|setting) '[\w$]{1,30}'\))?$/,
  /^[\w$]{1,30}(?:\.[\w$]{1,30}){0,3} is (?:not a function|not defined|not iterable|undefined|null)$/,
  /^(?:undefined|null) is not (?:an object|a function|iterable)$/,
  /^Invalid (?:time value|date|array length)$/,
  /^Maximum call stack size exceeded$/,
];

export function issueFor(error: Pick<SentryError, "shortId" | "metadata">) {
  const file = fileOf(error.metadata.filename);
  return {
    title: `${error.shortId}: ${kindOf(error.metadata.type)}${file ? ` in ${file}` : ""}`,
    body: `The live site reported this error. Its details are in Sentry under ${error.shortId}, and stay there because this page is public.`,
  };
}

/** The errors without an issue, and the closed issues whose error came back. */
export function whatToDo(errors: SentryError[], issues: Issue[]) {
  const open: SentryError[] = [];
  const again: Issue[] = [];
  for (const error of errors) {
    const issue = issues.find(({ title }) => title.startsWith(`${error.shortId}:`));
    if (!issue) open.push(error);
    // The version with the mistake can still be in an open window for a while.
    else if (issue.closed_at && Date.parse(error.lastSeen) > Date.parse(issue.closed_at) + 86_400_000)
      again.push(issue);
  }
  const most = Math.min(mostAtOnce, Math.max(0, mostOpen - issues.filter(({ state }) => state === "open").length));
  return { open: open.slice(0, most), again: again.slice(0, Math.max(0, most - open.length)) };
}

/** What Claude reads: the error in short, and where in DayDesk's own code it happened. */
export function aboutEvent(shortId: string, { entries }: SentryEvent) {
  const values = entries.find(({ type }) => type === "exception")?.data?.values ?? [];
  return {
    error: shortId,
    exceptions: values.slice(0, 5).map(({ type, value, stacktrace }) => ({
      type: kindOf(type),
      said: (value ?? "").replaceAll(/\s+/g, " ").slice(0, 300),
      where: (stacktrace?.frames ?? [])
        .filter(({ filename }) => fileOf(filename))
        .slice(-15)
        .map((frame) => ({ file: fileOf(frame.filename), function: frame.function?.slice(0, 80), line: frame.lineNo })),
    })),
  };
}

type About = ReturnType<typeof aboutEvent>;

/** Whether everything that came with the error has a usual shape. Only then may its mend go live by itself. */
export const isUsual = ({ exceptions }: About) =>
  exceptions.length > 0 &&
  exceptions.every(
    ({ said, where }) =>
      usualWords.some((shape) => shape.test(said)) &&
      where.length > 0 &&
      where.every(({ function: name }) => !name || /^(?:async )?[\w$.<>]{1,60}$/.test(name)),
  );

/** Whether a change repeats what an error said. The change is public, and an error can hold a name. */
export const repeats = ({ exceptions }: About, change: string) => {
  const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const written = ` ${words(change).join(" ")} `;
  return exceptions
    .filter(({ said }) => !usualWords.some((shape) => shape.test(said)))
    .some(({ said }) => {
      const all = words(said);
      // Three words in a row, or all of a shorter one.
      const runs = all.length < 3 ? [all] : all.slice(2).map((_, at) => all.slice(at, at + 3));
      return runs.some((run) => run.length && written.includes(` ${run.join(" ")} `));
    });
};

async function ask<T>(address: string): Promise<T> {
  const answer = await fetch(`${sentry}${address}`, {
    headers: { authorization: `Bearer ${process.env.SENTRY_READ_TOKEN}` },
    signal: AbortSignal.timeout(30_000),
  });
  if (!answer.ok) throw new Error(`Sentry answered ${answer.status}`);
  return (await answer.json()) as T;
}
const github = (...words: string[]) => execFileSync("gh", ["api", ...words], { encoding: "utf8" });

async function openIssues() {
  const repository = `repos/${process.env.GITHUB_REPOSITORY}`;
  const query = new URLSearchParams({ query: "is:unresolved environment:production", statsPeriod: "14d", limit: "50" });
  const errors = await ask<SentryError[]>(`/projects/${organisation}/daydesk/issues/?${query}`);
  const issues: Issue[] = [];
  for (let page = 1, last = 100; last === 100; page++) {
    const some = JSON.parse(
      github(`${repository}/issues?labels=${label}&state=all&per_page=100&page=${page}`, "--method", "GET"),
    ) as Issue[];
    issues.push(...some);
    last = some.length;
  }
  const { open, again } = whatToDo(errors, issues);
  const start = (number: number) =>
    github(
      `${repository}/actions/workflows/sentry-autofix.yml/dispatches`,
      "-f",
      "ref=main",
      "-f",
      `inputs[issue]=${number}`,
    );
  for (const error of open) {
    const { title, body } = issueFor(error);
    const made = JSON.parse(
      github(`${repository}/issues`, "-f", `title=${title}`, "-f", `body=${body}`, "-f", `labels[]=${label}`),
    ) as Issue;
    start(made.number);
  }
  for (const { number } of again) {
    github(`${repository}/issues/${number}`, "--method", "PATCH", "-f", "state=open");
    start(number);
  }
  console.log(`${errors.length} open errors in Sentry, ${open.length} new, ${again.length} came back.`);
}

async function show(shortId: string) {
  if (!/^DAYDESK-[A-Z0-9]{1,8}$/.test(shortId)) throw new Error("That isn't the name of an error.");
  const { groupId } = await ask<{ groupId: string }>(`/organizations/${organisation}/shortids/${shortId}/`);
  const event = await ask<SentryEvent>(`/organizations/${organisation}/issues/${groupId}/events/latest/`);
  process.stdout.write(`${JSON.stringify(aboutEvent(shortId, event), null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [what, name = "", change = ""] = process.argv.slice(2);
  const about = () => JSON.parse(readFileSync(name, "utf8")) as About;
  if (what === "kind") console.log(isUsual(about()) ? "usual" : "unusual");
  else if (what === "quotes") {
    if (repeats(about(), readFileSync(change, "utf8"))) throw new Error("The change repeats what the error said.");
  } else if (!process.env.SENTRY_READ_TOKEN)
    console.log("::notice::SENTRY_READ_TOKEN isn't set yet, so nothing was read.");
  else if (what === "show") await show(name);
  else if (process.env.CLAUDE_IS_SET !== "true")
    // An issue that nobody takes up would never be looked at again.
    console.log("::notice::Claude's key isn't set yet, so no issue was opened.");
  else await openIssues();
}
