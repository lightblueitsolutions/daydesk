/**
 * PCs are called devices from 24 December 2026 on, in the database too (docs/decision-log.md). The site and the database aren't
 * released in the same second, so for that change this file lets either one work with the other's names. It goes away afterwards.
 */
export type Names = "old" | "new";

/** The names that this version of the site uses itself. */
const own: Names = "old";

/** Where "device" means the computer, and not somebody's browser: new name, old name, values by their new names. */
const calls: [string, string, string[]][] = [
  ["device_page", "pc_page", ["device_number"]],
  ["device_logs", "pc_logs", ["device_number"]],
  ["device_assign", "pc_assign", ["device_id", "device_use"]],
  ["device_key_cancel", "pc_key_cancel", ["device_id"]],
  ["device_account_match", "pc_account_match", []],
  ["device_choices", "pc_choices", []],
  ["devices_page", "pcs_page", []],
  ["peripherals_log", "devices_log", []],
  ["device_enrol", "device_enrol", ["device_name"]],
  ["device_check_in", "device_check_in", ["device_clock"]],
  ["live_start", "live_start", ["devices"]],
  ["record_start", "record_start", ["device"]],
  ["seats_request", "seats_request", ["device_seats"]],
];

/** Here "device" is somebody's browser, or the change that is told is history. */
const untouched = ["sessions_list", "audit_list", "audit_download", "console_activity"];

/** Under these keys a stored code can stand, such as the level of a setting or the name of a report. */
const coded = /^(level|levels|kind|kinds|type|types|report|reports|list|about|target_kind)$/;

const newWord = (word: string) => word.replace(/(?<![A-Za-z])pc(s?)(?![a-z])/g, "device$1");
const oldWord = (word: string) => word.replace(/(?<![A-Za-z])device(s?)(?![a-z])/g, "pc$1");

const rights = { old: /^pcs\.(view|manage)$/, new: /^devices\.(view|manage)$/ };
const alone = { old: /^(pc_silent|pc_name|pc_use|no_pc)$/, new: /^(device_silent|device_name|device_use|no_device)$/ };
const code = { old: /^pcs?(_[a-z]+)*$/, new: /^devices?(_[a-z]+)*$/ };

function words(text: string, key: string, to: Names) {
  const from = to === "new" ? "old" : "new";
  const change = to === "new" ? newWord : oldWord;
  if (rights[from].test(text) || alone[from].test(text) || (coded.test(key) && code[from].test(text)))
    return change(text);
  return to === "new"
    ? text.replaceAll("{{pc_name}}", "{{device_name}}")
    : text.replaceAll("{{device_name}}", "{{pc_name}}");
}

/** The same value with the other names, all the way down. */
function renamed(value: unknown, to: Names, key = ""): unknown {
  if (typeof value === "string") return words(value, key, to);
  if (Array.isArray(value)) return value.map((one) => renamed(one, to, key));
  if (!value || typeof value !== "object") return value;
  // A USB stick was a "device" until now.
  const isStick = to === "new" ? "device" in value && "event" in value : "usb_device" in value;
  const keyNow = (was: string) => {
    if (was === "device_key") return was;
    if (isStick && was === (to === "new" ? "device" : "usb_device")) return to === "new" ? "usb_device" : "device";
    return to === "new" ? newWord(was) : oldWord(was);
  };
  return Object.fromEntries(Object.entries(value).map(([was, one]) => [keyNow(was), renamed(one, to, was)]));
}

/** What to ask a database that has the other names. What an installed program sent (`sent`) keeps its own names inside. */
export function askedAs(
  name: string,
  values: Record<string, unknown>,
  to: Names,
  sent = false,
): [string, Record<string, unknown>] {
  const call = calls.find(([now]) => now === name);
  const called = to === "old" ? (call?.[1] ?? name) : name === "devices_log" ? "peripherals_log" : newWord(name);
  const valued = (key: string) => (to === "new" ? newWord(key) : call?.[2].includes(key) ? oldWord(key) : key);
  return [
    called,
    Object.fromEntries(
      Object.entries(values).map(([key, value]) => [valued(key), sent ? value : renamed(value, to, key)]),
    ),
  ];
}

/** What such a database answered, in the names of this site. */
export const answeredAs = (name: string, answer: unknown, to: Names) =>
  untouched.includes(name) ? answer : renamed(answer, to, name === "import_choices" ? "kinds" : "");

/** A refusal names the value that was wrong, as `pc_use` or as `invalid: pc_use`. */
const refusedAs = (said: string, to: Names) =>
  said.replace(/(?<=^|^[a-z_]+: )[a-z_]+$/, (value) => words(value, "kind", to));

/** The database doesn't know a function, a table or a column by the name that was used. */
export const unknownName = (code: string | undefined) =>
  ["PGRST202", "PGRST204", "PGRST205", "42883", "42P01", "42703"].includes(code ?? "");

let known: { names: Names; until: number } | undefined;

export const forgetNames = () => void (known = undefined);

/** Which names the database has now. The new ones stay; the old ones are asked for again after a second. */
export async function databaseNames(): Promise<Names> {
  if (known && performance.now() < known.until) return known.names;
  try {
    // Nobody may run this without a sign-in. The refusal says whether it is there.
    const answer = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/pc_choices`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "" },
      body: "{}",
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    const { code } = (await answer.json().catch(() => ({}))) as { code?: string };
    if (!code || code.startsWith("PGRST00")) return known?.names ?? own;
    const names = code === "PGRST202" ? "new" : "old";
    known = { names, until: names === "new" ? Infinity : performance.now() + 1000 };
    return names;
  } catch {
    return known?.names ?? own;
  }
}

/**
 * Asks with the names that the database has now. While it changes them it knows neither for a moment, so a question that it
 * didn't understand is asked again, for 5 seconds at most. Nothing was done by such a question.
 */
export async function inItsNames<Answer>(
  name: string,
  values: Record<string, unknown>,
  ask: (name: string, values: Record<string, unknown>) => PromiseLike<Answer>,
  problem: (answer: Answer) => string | undefined,
  sent = false,
): Promise<{ answer: Answer; own: (data: unknown) => unknown; refusal: (said: string) => string }> {
  for (let turn = 1; ; turn++) {
    const names = await databaseNames();
    const answer = await (names === own ? ask(name, values) : ask(...askedAs(name, values, names, sent)));
    if (!unknownName(problem(answer)) || turn === 10)
      return {
        answer,
        own: (data) => (names === own || sent ? data : answeredAs(name, data, own)),
        refusal: (said) => (names === own ? said : refusedAs(said, own)),
      };
    forgetNames();
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}
