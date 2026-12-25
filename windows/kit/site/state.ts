import type { ListedPerson, Mode, PersonDetails } from "@/modules/people/data";

/** What the stand-in server keeps for these pages. */
export type Kept = {
  company: string;
  /** The computer on which the trial runs, by its Windows name. */
  computer: string;
  mode: Record<string, Mode | null>;
  idle: number;
  rules: Record<string, boolean>;
};
const address = "/stand-in/site";
let now: Kept;
const readers = new Set<() => void>();

export const kept = () => now;
export const listen = (reader: () => void) => {
  readers.add(reader);
  return () => readers.delete(reader);
};
export async function read() {
  now = (await (await fetch(address)).json()) as Kept;
  readers.forEach((tell) => tell());
}
export async function keep(changes: Partial<Kept>) {
  await fetch(address, { method: "POST", body: JSON.stringify(changes) });
  await read();
}

/** The first one is the person of the computer on which the trial runs. */
export const names = ["Anjali Thomas", "Rahul Varma", "Anjali Menon", "Arjun Menon"];
const isAdmin = (id: number) => id === 3;

export const listed = (): ListedPerson[] =>
  names.map((name, id) => ({
    id: String(id),
    user_number: `4012834${id}`,
    name,
    username: name.toLowerCase().replace(" ", "."),
    employee_id: null,
    title: "Executive",
    role: isAdmin(id) ? "Super Admin" : "Employee",
    is_super_admin: isAdmin(id),
    location: "Head Office",
    area: "Sales",
    teams: ["Sales"],
    mode: now.mode[name] ?? "interactive",
    own_mode: Boolean(now.mode[name]),
    is_monitored: true,
    has_work_login: true,
    task_check_on: false,
    status: "active",
  }));

export function detailsOf(id: string): PersonDetails {
  const one = listed()[Number(id)]!;
  const [first_name, last_name] = one.name.split(" ") as [string, string];
  return {
    ...one,
    first_name,
    last_name,
    preferred_name: null,
    mobile: null,
    email: null,
    role_id: one.is_super_admin ? "admin" : "employee",
    role_mode: "interactive",
    manager_id: null,
    manager: null,
    area_id: "sales",
    team_ids: ["sales"],
    profile_id: null,
    profiles: null,
    more_profiles: null,
    mode: now.mode[one.name] ?? null,
    private_time_allowed: true,
    is_me: one.is_super_admin,
    signs_in: false,
    invited_until: null,
    two_factor_rule: "off",
    two_factor: null,
    two_factor_on: null,
    two_factor_locked: null,
    scope: [],
  };
}
