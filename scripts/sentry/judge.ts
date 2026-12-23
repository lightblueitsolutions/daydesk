/**
 * Decides whether a change that Claude made by itself may go live once every check has passed, or waits for a person
 * (.github/workflows/sentry-autofix.yml). It reads the change only, never what Claude says about it. What it can't read
 * with certainty waits.
 *
 *   node scripts/sentry/judge.ts change.patch usual     prints "ok", or one reason to wait on each line
 *
 * The change has to come from git itself, after it was applied: `git diff --cached --no-renames --no-ext-diff --no-textconv`.
 * "usual" says that the error had one of the usual shapes (errors.ts). In any other a stranger's words may stand.
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** The only places that a small change may be in: what a page shows, and tests of plain functions. */
const ordinary =
  /^(src\/(modules\/(work|activity|insights|reports|overview|shifts|targets|search)|ui)\/[\w-]+\.tsx|tests\/unit\/[\w-]+\.test\.ts)$/;
/** Even there: where a small mistake does great harm. */
const careful =
  /client|rate|budget|money|file|sign|security|session|role|right|scope|member|people|person|delete|remove|export|download|email|form/;
/** What a mend of an ordinary mistake has no need for. */
const powers =
  /process|globalThis|\bglobal\b|window\b|document\b|navigator|\bfetch\b|XMLHttp|WebSocket|EventSource|Beacon|Worker|\bImage\b|\/\/[\w[]|:\/\/|\beval\b|Function|constructor|__proto__|prototype|\bimport\b|\bexport\b|require|innerHTML|InnerHTML|srcDoc|\bsrc\b|\bhref\b|\baction\b|<\w*(script|iframe|object|embed|link|form|img|svg|style)\b|asServer|asPerson|cookie|headers|use server|use client|eslint|@ts-|\\[ux]|atob|btoa|CharCode|CodePoint|\[\s*["'`]|`/i;

type File = { name: string; isNew: boolean; added: string[]; removed: string[] };

/** Reads a change as git writes it, line by line. Anything else than what is expected makes the whole of it unreadable. */
function read(patch: string): File[] | undefined {
  const lines = patch.replace(/\n$/, "").split("\n");
  const files: File[] = [];
  let at = 0;
  while (at < lines.length) {
    const name = /^diff --git a\/([\w()[\]./-]+) b\/\1$/.exec(lines[at++]!)?.[1];
    if (!name) return undefined;
    const isNew = lines[at] === "new file mode 100644";
    if (isNew) at++;
    if (!/^index [0-9a-f]+\.\.[0-9a-f]+( 100644)?$/.test(lines[at++] ?? "")) return undefined;
    if (lines[at++] !== (isNew ? "--- /dev/null" : `--- a/${name}`) || lines[at++] !== `+++ b/${name}`)
      return undefined;
    const file: File = { name, isNew, added: [], removed: [] };
    while (at < lines.length && !lines[at]!.startsWith("diff --git ")) {
      const part = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(lines[at++]!);
      if (!part) return undefined;
      let [before, after] = [Number(part[1] ?? 1), Number(part[2] ?? 1)];
      while (before > 0 || after > 0) {
        const line = lines[at++];
        if (line === undefined) return undefined;
        if (line[0] === "+") {
          after--;
          file.added.push(line.slice(1));
        } else if (line[0] === "-") {
          before--;
          file.removed.push(line.slice(1));
        } else if (line[0] === " ") {
          before--;
          after--;
        } else if (!line.startsWith("\\ ")) return undefined;
      }
      if (before || after) return undefined;
      if (lines[at]?.startsWith("\\ ")) at++;
    }
    files.push(file);
  }
  return files;
}

export function reasonsToWait(patch: string, usual: boolean): string[] {
  const reasons = new Set<string>();
  if (!patch.trim()) return ["nothing was changed"];
  const files = read(patch);
  if (!files) return ["it does more to a file than change its text"];
  if (!usual) reasons.add("the error isn't one of the usual kinds");
  const [tests, code] = [
    files.filter(({ name }) => name.startsWith("tests/")),
    files.filter(({ name }) => !name.startsWith("tests/")),
  ];
  if (files.some(({ name }) => !ordinary.test(name))) reasons.add("it is outside what an ordinary page shows");
  if (code.some(({ name }) => careful.test(name)))
    reasons.add("it touches people, rights, money, data that leaves or a form");
  if (code.some(({ isNew }) => isNew)) reasons.add("it adds a file");
  if (code.length > 2) reasons.add("it changes many files");
  if (!code.length) reasons.add("it changes no page");
  if (!tests.length) reasons.add("no test came with it");
  if (tests.some(({ removed }) => removed.length)) reasons.add("it changes a test that was there before");
  const count = (some: File[]) => some.reduce((sum, { added, removed }) => sum + added.length + removed.length, 0);
  if (count(code) > 30 || count(tests) > 120) reasons.add("it is long");
  if (code.some(({ added }) => powers.test(added.join("\n")))) reasons.add("it does more than mend a page");
  return [...reasons];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const reasons = reasonsToWait(readFileSync(process.argv[2]!, "utf8"), process.argv[3] === "usual");
  console.log(reasons.length ? reasons.join("\n") : "ok");
}
