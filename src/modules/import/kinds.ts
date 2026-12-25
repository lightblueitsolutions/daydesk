import { count } from "@/lib/formats";
import { mobileFrom } from "@/modules/people/typed";
import type { Modules } from "@/modules/me/modules";
import type { Words } from "@/modules/words/words";

export const importPage = "/set-import";

/** What can come from a spreadsheet, by the names that the database has for them. */
export const kinds = ["users", "devices", "tasks", "apps"] as const;
export type Kind = (typeof kinds)[number];
export const kindNamed = (asked: unknown) => kinds.find((kind) => kind === asked);

/** The most rows at a time, so that a preview of all of them takes a few seconds. */
export const mostRows = 500;

type ImportColumn = {
  /** Its name in the database. */
  key: string;
  head: string;
  /** What a problem calls it, where the head of the column doesn't read well. */
  called?: string;
  /** Other heads that mean the same. */
  also?: string[];
  needed?: boolean;
  /** What the template says about it. */
  about: string;
  example: string;
};
export type AboutKind = {
  title: string;
  /** One of them: "12 users". */
  one: string;
  many: string;
  /** The line below the title. */
  about: string;
  columns: ImportColumn[];
  /** The columns of the preview, beside the row's number and its problem. */
  shown: [string, string];
};

export function aboutKinds(
  { location, area, team, project, task }: Words,
  has: Modules = { monitoring: true, work: true },
): Record<Kind, AboutKind> {
  const place = [
    {
      key: "location",
      head: location.One,
      about: `Needed when two ${location.many} have an ${area.one} of the same name.`,
      example: "Head Office",
    },
    { key: "area", head: area.One, about: `As it is called in ${location.One} Master.`, example: "Sales" },
  ];
  return {
    users: {
      ...{ title: "Users", one: "user", many: "users", shown: ["name", "username"] },
      about: `Name, username, email, role, ${location.one}, ${area.one}, ${team.many}${has.monitoring ? ", mode" : ""}`,
      columns: [
        {
          key: "name",
          head: "Name",
          also: ["full name"],
          needed: true,
          about: "First name, then the rest.",
          example: "Asha Rao",
        },
        {
          key: "username",
          head: "Username",
          needed: true,
          about:
            "What they sign in with. Nobody else in DayDesk can have the same one. Leave it empty, with the email, for someone who never signs in.",
          example: "asha.rao",
        },
        {
          key: "email",
          head: "Email",
          also: ["email address", "e-mail"],
          needed: true,
          about: "Their invitation goes here.",
          example: "asha.rao@example.com",
        },
        { key: "role", head: "Role", needed: true, about: "As it is called in Role Master.", example: "Employee" },
        place[0]!,
        { ...place[1]!, needed: true },
        {
          key: "teams",
          head: team.Many,
          also: [team.One],
          about: "Several with a comma between them.",
          example: "Sales, Support",
        },
        ...(has.monitoring
          ? [
              {
                key: "mode",
                head: "Mode",
                about: "Interactive or Background. Empty: as the company has it.",
                example: "Interactive",
              },
            ]
          : []),
        ...(has.work
          ? [{ key: "work_login", head: "Work login", about: "Yes or No. Yes takes one Work seat.", example: "No" }]
          : []),
        { key: "employee_id", head: "Employee ID", about: "Your own number for them.", example: "E-1024" },
        { key: "title", head: "Designation", about: "Their job.", example: "Accounts Executive" },
        {
          key: "mobile",
          head: "Mobile",
          also: ["mobile number", "phone"],
          about: "Ten digits, or with a country code.",
          example: "+91 98450 00000",
        },
        {
          key: "manager",
          head: "Reporting manager",
          also: ["manager"],
          about: "Their name or username. They must be in DayDesk already.",
          example: "meera.k",
        },
      ],
    },
    devices: {
      ...{ title: "Devices", one: "device", many: "devices", shown: ["name", "person"] },
      about: `Device name, used by, ownership, ${area.one}, person`,
      columns: [
        {
          key: "name",
          head: "Device name",
          also: ["device", "pc", "pc name", "pc number", "windows name", "device number", "name"],
          needed: true,
          about: "Its name in DayDesk, such as DEV-001, or in Windows. The device must have joined DayDesk already.",
          example: "ACCOUNTS-01",
        },
        {
          key: "use",
          head: "Used by",
          called: "use",
          also: ["use", "pc use", "pc type", "type"],
          needed: true,
          about: "One person, Several people or Shared.",
          example: "One person",
        },
        {
          key: "ownership",
          head: "Ownership",
          also: ["owner"],
          about: "Company or Employee. Empty: as it is now, or Company for a device that isn't set up yet.",
          example: "Company",
        },
        place[0]!,
        {
          ...place[1]!,
          about: `Needed for a multi-user or shared device. A one-person device stands where its person does.`,
        },
        {
          key: "person",
          head: "Person",
          also: ["user"],
          about: "Their name or username. Needed for a one-person device.",
          example: "asha.rao",
        },
        {
          key: "work_accounts",
          head: "Work accounts",
          also: ["work account"],
          about:
            "Only where some Windows accounts are private: the ones to monitor, with a comma between them. All others are private then. Needed for an employee's own device. Empty: as they are now.",
          example: "asha.office",
        },
      ],
    },
    tasks: {
      ...{ title: task.Many, one: task.one, many: task.many, shown: ["title", "project"] },
      about: `${project.One} code, title, assignee, due, estimate`,
      columns: [
        {
          key: "project",
          head: `${project.One} code`,
          also: [
            project.One,
            "project code", // words-ok: DayDesk's own word is understood, too
            "code",
          ],
          needed: true,
          about: `Such as P001. The ${project.one} must be there already.`,
          example: "P001",
        },
        {
          key: "title",
          head: "Title",
          also: [task.One],
          needed: true,
          about: "What has to be done.",
          example: "Send the price list",
        },
        {
          key: "assignee",
          head: "Assignee",
          also: ["assigned to", "person"],
          needed: true,
          about: "Their name or username.",
          example: "asha.rao",
        },
        { key: "due", head: "Due", also: ["due date", "due on"], about: "A date.", example: "2027-01-15" },
        { key: "estimate", head: "Estimate", also: ["estimate (hours)", "hours"], about: "In hours.", example: "1.5" },
      ],
    },
    apps: {
      ...{ title: "App lists", one: "row", many: "rows", shown: ["name", "group"] },
      about: "App or website, group",
      columns: [
        {
          key: "name",
          head: "App or website",
          also: ["app", "website", "site", "name"],
          needed: true,
          about: "The name of the app, or the address of the website. It goes on the company's list.",
          example: "tallysolutions.com",
        },
        {
          key: "group",
          head: "Group",
          also: ["productivity"],
          needed: true,
          about: "Productive, Neutral or Unproductive.",
          example: "Productive",
        },
      ],
    },
  };
}

/** A row of a spreadsheet: its number there, and what its cells say. */
export type ImportRow = { row: number } & Record<string, string | number>;

const plain = (head: string) =>
  head
    .toLowerCase()
    .replace(/[\s*_:.-]+/g, " ")
    .trim();

/** The rows below the heads. Columns can stand in any order, and those that aren't ours are left out. */
export function rowsFrom(cells: string[][], { columns }: AboutKind): { rows: ImportRow[] } | { problem: string } {
  const first = cells.findIndex((row) => row.some((cell) => cell.trim()));
  if (first < 0) return { problem: "This file is empty. Download the template and fill it." };
  const heads = cells[first]!.map(plain);
  const places = columns.map((column) => ({
    ...column,
    place: [column.head, ...(column.also ?? [])].map((head) => heads.indexOf(plain(head))).find((place) => place >= 0),
  }));
  const missing = places.filter(({ needed, place }) => needed && place === undefined).map(({ head }) => `"${head}"`);
  if (missing.length)
    return {
      problem: `This file has no column ${missing.join(" or ")}. Download the template and keep its first row as it is.`,
    };
  const rows = cells.flatMap((row, at): ImportRow[] => {
    if (at <= first) return [];
    const said = places.flatMap(({ key, place }) => {
      const cell = place === undefined ? "" : (row[place] ?? "").trim();
      return cell ? [[key, tidy(key, cell)] as const] : [];
    });
    return said.length ? [{ row: at + 1, ...Object.fromEntries(said) }] : [];
  });
  if (!rows.length) return { problem: "Only the first row is filled. Add one row for each line below it." };
  if (rows.length > mostRows)
    return { problem: `This file has ${rows.length} rows. ${mostRows} is the most at a time, so split it.` };
  return { rows };
}

function tidy(key: string, cell: string) {
  if (key === "mobile") return mobileFrom(cell);
  if (key === "due") return dateFrom(cell) ?? cell;
  if (key === "estimate") return cell.replace(/\s*(h|hours?|hrs?)$/i, "").slice(0, 100);
  return cell.slice(0, 500);
}

const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** 2027-01-15 from that, 15/01/2027, 15-1-27 or 15 Jan 2027. The day comes first, as in India. */
export function dateFrom(typed: string) {
  const whole = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(typed);
  const other = /^(\d{1,2})[\s/.-]+(\d{1,2}|[a-z]{3,9})[\s/.,-]+(\d{4}|\d{2})$/i.exec(typed);
  if (!whole && !other) return undefined;
  const [year, month, day] = whole ? whole.slice(1) : [other![3]!, other![2]!, other![1]!];
  const number = /^\d/.test(month!) ? Number(month) : months.indexOf(month!.slice(0, 3).toLowerCase()) + 1;
  const made = `${year!.length === 2 ? `20${year}` : year}-${String(number).padStart(2, "0")}-${day!.padStart(2, "0")}`;
  const read = new Date(`${made}T00:00:00Z`);
  return !Number.isNaN(read.getTime()) && read.toISOString().startsWith(made) ? made : undefined;
}

/** What the database says about a row that can't be imported. */
export type Problem = { row: number; why: string };
export type Preview = { id: string; found: number; good: number; problems: Problem[] };

const boxKeys: Record<string, string> = { due_on: "due", device_use: "use", role_id: "role", assignee_id: "assignee" };

/** In words, for the row it is about: 'Unknown location "Kollam"'. */
export function problemWords(why: string, row: ImportRow, { columns, many }: AboutKind) {
  const [, reason, box] = /^(\w+)(?:: ?(.*))?$/.exec(why) ?? [];
  if (reason === "seat_needed") return "No free Work seat";
  if (reason === "not_held") return "Needs rights that your role doesn't have";
  const column = columns.find(({ key }) => key === (boxKeys[box ?? ""] ?? box));
  if (!column) return "Can't be imported";
  const said = String(row[column.key] ?? "");
  const { head } = column;
  const name = column.called ?? (/^[A-Z]{2}/.test(head) ? head : head[0]!.toLowerCase() + head.slice(1));
  if (!said) return `No ${name}`;
  if (reason === "duplicate")
    return column.key === "username" ? "Duplicate username (product-wide)" : `${column.head} is already used`;
  if (reason === "unknown") return `Unknown ${name} "${said}"`;
  if (reason === "several") return `More than one ${name} "${said}"`;
  if (column.key === "assignee") return `"${said}" needs a Work login to get ${many}`;
  if (column.key === "role") return `Role "${said}" can't be given here`;
  return `Bad ${name}`;
}

export const importedWords = (kind: Kind, good: number, skipped: number, { one, many }: AboutKind) =>
  [
    `Imported ${count(good, one, many)}.`,
    ...(kind === "users" ? ["Invitations go out by email."] : []),
    // Whoever uploads the whole file again would get the others twice.
    ...(skipped
      ? [
          `${count(skipped, "row")} skipped. Fix ${skipped === 1 ? "it" : "them"} and upload only ${skipped === 1 ? "that row" : "those"}.`,
        ]
      : []),
  ].join(" ");
