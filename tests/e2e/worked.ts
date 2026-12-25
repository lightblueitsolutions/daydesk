import { at } from "./made-up-device";
import type { Added } from "./office";
import { sql } from "./people";

const after = (time: string, minutes: number) => new Date(Date.parse(at(time)) + minutes * 60_000).toISOString();

/** Yesterday the person used these for so many minutes, one after the other, from ten o'clock on. */
export async function used(
  customer: { id: string },
  person: Added,
  device: { id: string },
  what: [name: string, lasts: number][],
) {
  let begins = 0;
  for (const [name, lasts] of what) {
    const isSite = name.includes(".");
    const when = [after("10:00", begins), after("10:00", (begins += lasts))];
    await sql(
      `insert into public.activity_minutes (entity_id, device_id, person_id, location_id, area_id, minute_at, state, keys)
       select p.entity_id, p.id, $2, p.location_id, p.area_id, m, 'active', 20 from public.devices p,
         generate_series($3::timestamptz, $4::timestamptz - interval '1 minute', '1 minute') m where p.id = $1`,
      [device.id, person.id, ...when],
    );
    await sql(
      `insert into public.app_usage (entity_id, device_id, person_id, location_id, area_id, started_at, ended_at, id, app_name, site_host)
       select p.entity_id, p.id, $2, p.location_id, p.area_id, $3, $4, gen_random_uuid(), $5, $6 from public.devices p where p.id = $1`,
      [device.id, person.id, ...when, isSite ? "Google Chrome" : name, isSite ? name : null],
    );
  }
}

/** Yesterday the person's timer ran on the task from ten o'clock on. */
export async function timed(code: string, person: Added, minutes: number, reason = "person") {
  await sql(
    `with entry as (
       insert into public.timer_entries (entity_id, task_id, person_id, started_at, ended_at, state, stop_reason, safety_hours)
         select t.entity_id, t.id, $2, $3, $4, 'stopped', $5::text, case $5::text when 'safety' then 10 end from public.tasks t
         where t.code = $1 and t.entity_id = (select entity_id from public.users where id = $2)
         returning *)
     insert into public.timer_segments (entity_id, timer_entry_id, from_at, to_at, kind)
       select entity_id, id, started_at, ended_at, 'work' from entry`,
    [code, person.id, at("10:00"), after("10:00", minutes), reason],
  );
}
