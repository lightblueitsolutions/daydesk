import type { Query } from "./client";
import type { Customer, Person } from "./two-customers";

/** A day in India, where the made-up customers' locations are: so many days after today. */
export const dayFromNow = (days: number) =>
  new Date(Date.now() + 5.5 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10);
/** Everything happens yesterday, unless a test says otherwise. */
export const yesterday = dayFromNow(-1);
export const at = (time: string, day = yesterday) => new Date(`${day}T${time}+05:30`);
export const after = (time: string, minutes: number, day = yesterday) =>
  new Date(at(time, day).getTime() + minutes * 60_000);

/** A timer on a task, that ran from a time on: "w40 p10 w20" is work, a pause and work again. */
export async function timed(
  query: Query,
  a: Customer,
  from: string,
  parts: string,
  more: { task?: string; who?: Person; day?: string } = {},
) {
  const { task = a.task, who = a.people.employee, day = yesterday } = more;
  const lengths = parts
    .split(" ")
    .map((part) => ({ kind: part[0] === "w" ? "work" : "paused", lasts: +part.slice(1) }));
  const [entry] = await query<{ id: string }>(
    `insert into public.timer_entries (entity_id, task_id, person_id, started_at, ended_at, state, stop_reason)
     values ($1, $2, $3, $4, $5, 'stopped', 'person') returning id`,
    [
      a.id,
      task,
      who.id,
      at(from, day),
      after(
        from,
        lengths.reduce((sum, { lasts }) => sum + lasts, 0),
        day,
      ),
    ],
  );
  let begins = 0;
  for (const { kind, lasts } of lengths) {
    await query(
      "insert into public.timer_segments (entity_id, timer_entry_id, from_at, to_at, kind) values ($1, $2, $3, $4, $5)",
      [a.id, entry!.id, after(from, begins, day), after(from, (begins += lasts), day), kind],
    );
  }
  return entry!.id;
}

/** What the employee's device sent: "Tally 40, youtube.com 3, private 10". A name with a dot is a website, in a browser. */
export async function used(query: Query, a: Customer, from: string, what: string, day = yesterday) {
  let begins = 0;
  for (const part of what.split(", ")) {
    const [, name, lasts] = /^(.+) (\d+)$/.exec(part)!;
    const [starts, ends] = [after(from, begins, day), after(from, (begins += Number(lasts)), day)];
    const here = [a.id, a.devices.employee, a.people.employee.id, a.locations.head, a.areas.stores, starts, ends];
    await query(
      `insert into public.activity_minutes (entity_id, device_id, person_id, location_id, area_id, minute_at, state, keys)
       select $1, $2, $3, $4, $5, m, $8, $9 from generate_series($6::timestamptz, $7::timestamptz - interval '1 minute', '1 minute') m`,
      [...here, name === "private" ? "private" : "active", name === "private" ? 0 : 20],
    );
    if (name !== "private")
      await query(
        `insert into public.app_usage (entity_id, device_id, person_id, location_id, area_id, started_at, ended_at, id, app_name, site_host)
         values ($1, $2, $3, $4, $5, $6, $7, gen_random_uuid(), $8, $9)`,
        [...here, name!.includes(".") ? "Google Chrome" : name, name!.includes(".") ? name : null],
      );
  }
}
