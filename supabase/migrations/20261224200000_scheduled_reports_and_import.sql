-- M28, first part: reports that are sent by themselves, and rows from a spreadsheet.

------------------------------------------------------------------------------------------------------- who gets an email

-- A report that goes out daily, weekly or monthly. It is made with the eyes of the person who set it up, so it never shows
-- more than they may see at that moment.
create table public.report_schedules (
  id uuid primary key,
  entity_id uuid not null references public.entities (id),
  owner_id uuid not null,
  report text not null,
  format text not null check (format in ('xlsx', 'pdf')),
  repeats text not null check (repeats in ('daily', 'weekly', 'monthly')),
  next_at timestamptz not null,
  -- The last day that was sent, so that no day goes out twice when its owner moves to another time zone.
  sent_to date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_id, id),
  foreign key (entity_id, owner_id) references public.users (entity_id, id)
);
create index report_schedules_owner on public.report_schedules (entity_id, owner_id);
create index report_schedules_due on public.report_schedules (next_at);
create trigger touch before update on public.report_schedules for each row execute function app.touch();
alter table public.report_schedules enable row level security;

-- Who gets a scheduled report, or a rule's email (M17): a user of the company, or an address outside it. A user is kept as
-- the person, so an email follows when their address changes.
create table public.email_recipients (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  rule_id uuid,
  report_schedule_id uuid,
  user_id uuid,
  outside_email text check (outside_email = lower(outside_email) and char_length(outside_email) <= 254),
  created_at timestamptz not null default now(),
  check (num_nonnulls(rule_id, report_schedule_id) = 1),
  check (num_nonnulls(user_id, outside_email) = 1),
  foreign key (entity_id, report_schedule_id) references public.report_schedules (entity_id, id) on delete cascade,
  foreign key (entity_id, user_id) references public.users (entity_id, id)
);
create unique index email_recipients_schedule_user on public.email_recipients (report_schedule_id, user_id);
create unique index email_recipients_schedule_outside on public.email_recipients (report_schedule_id, outside_email);
create unique index email_recipients_rule_user on public.email_recipients (rule_id, user_id);
create unique index email_recipients_rule_outside on public.email_recipients (rule_id, outside_email);
create index email_recipients_schedule on public.email_recipients (entity_id, report_schedule_id);
create index email_recipients_user on public.email_recipients (entity_id, user_id);
alter table public.email_recipients enable row level security;

-- Someone's own schedules. Whoever sees the whole company sees those of everyone.
create policy report_schedules_read on public.report_schedules for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('reports.schedule'))
    and (owner_id = (select app.my_user_id()) or (select app.sees_everyone())));
create policy email_recipients_read on public.email_recipients for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('reports.schedule'))
    and exists (select from public.report_schedules s where s.id = report_schedule_id));
grant select on public.report_schedules, public.email_recipients to authenticated;

alter table public.export_jobs
  add column format text not null default 'xlsx' check (format in ('xlsx', 'pdf')),
  add column is_scheduled boolean not null default false,
  -- Empty once the schedule is removed. Then nobody gets the file.
  add column schedule_id uuid,
  -- The colleagues who may open the file, besides the person who asked for it.
  add column readers uuid[] not null default '{}',
  add foreign key (entity_id, schedule_id) references public.report_schedules (entity_id, id) on delete set null (schedule_id);
create index export_jobs_schedule on public.export_jobs (entity_id, schedule_id);

-- A link to one file for someone outside the company, who has no sign-in. Only the fingerprint is kept here; the link itself
-- waits in the outbox until its email has left. It ends with their place on the schedule.
create table app.file_links (
  token_hash text primary key,
  recipient_id uuid not null references public.email_recipients (id) on delete cascade,
  job_id uuid not null references public.export_jobs (id) on delete cascade,
  ends_at timestamptz not null
);
create index file_links_job on app.file_links (job_id);
create index file_links_recipient on app.file_links (recipient_id);
create index file_links_ends on app.file_links (ends_at);

-- "To" while someone types: 8 active users with an email at most, whose names begin with the words first, and how many
-- more there are. It looks in the name, the username, the email before the @, the employee ID and the designation.
create function public.email_people(typed text, chosen uuid[] default '{}') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.users;
  parts constant text[] := regexp_split_to_array(lower(trim(left(coalesce(typed, ''), 200))), '\s+');
begin
  select u.* into me from public.users u where u.id = app.my_user_id();
  if not (app.can('reports.schedule') or app.can('rules.manage')) then
    raise exception 'forbidden';
  end if;
  if parts = '{""}' then
    return '{"people": [], "more": 0}';
  end if;
  return (
    with fits as materialized (
      select u.id, app.full_name(u) as name, l.email, u.title,
        starts_with(lower(app.full_name(u)), parts[1]) or starts_with(lower(coalesce(u.preferred_name, '')), parts[1]) as is_first
      from public.users u join public.user_logins l on l.user_id = u.id
      cross join lateral (select lower(concat_ws(' ', app.full_name(u), u.preferred_name, l.username, split_part(l.email, '@', 1),
        u.employee_id, u.title)) as said) s
      where u.entity_id = me.entity_id and u.status = 'active' and u.id <> all (coalesce(chosen, '{}'))
        and not exists (select from unnest(parts) p where strpos(s.said, p) = 0 and strpos(lower(l.email), p) <> 1)
    )
    select jsonb_build_object('more', greatest((select count(*) from fits) - 8, 0), 'people', (
      select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'email', f.email, 'title', f.title)
        order by f.is_first desc, lower(f.name), f.id), '[]')
      from (select * from fits order by is_first desc, lower(name), id limit 8) f)));
end $$;

-- Keeps who was chosen for a rule or a schedule: `[{"user": id}, {"email": address}]`. An address that is one of the
-- company's users becomes that person, also before they have accepted their invitation.
create function app.save_recipients(me public.users, chosen jsonb, rule uuid, schedule uuid) returns void
language plpgsql set search_path = '' as $$
declare
  users uuid[];
  outside text[];
begin
  perform app.need(coalesce(jsonb_typeof(chosen) = 'array' and jsonb_array_length(chosen) between 1 and 20, false), 'to');
  select coalesce(array_agg(distinct coalesce(l.user_id, app.typed_id('to', c ->> 'user'))) filter (where c ? 'user' or l.user_id is not null), '{}'),
      coalesce(array_agg(distinct a.address) filter (where not c ? 'user' and l.user_id is null), '{}')
    into users, outside
    from jsonb_array_elements(chosen) c cross join lateral (select lower(trim(coalesce(c ->> 'email', ''))) as address) a
    left join public.user_logins l on not c ? 'user' and l.entity_id = me.entity_id and l.email = a.address
      and exists (select from public.users u where u.id = l.user_id and u.status <> 'deactivated');
  perform app.need(not exists (select from unnest(users) n where not exists (select from public.users u join public.user_logins l on l.user_id = u.id
    where u.id = n and u.entity_id = me.entity_id and u.status <> 'deactivated')), 'to');
  perform app.need(not exists (select from unnest(outside) o where o !~ '^[^@\s,;<>"]+@[^@\s,;<>"]+\.[^@\s,;<>"]+$' or char_length(o) > 254), 'to');
  delete from public.email_recipients r where r.entity_id = me.entity_id and (r.rule_id = rule or r.report_schedule_id = schedule);
  insert into public.email_recipients (entity_id, rule_id, report_schedule_id, user_id) select me.entity_id, rule, schedule, n from unnest(users) n;
  insert into public.email_recipients (entity_id, rule_id, report_schedule_id, outside_email) select me.entity_id, rule, schedule, o from unnest(outside) o;
end $$;

-- What the audit trail says about them. It keeps no email address, only where an outside one is.
create function app.recipients_told(schedule uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'to', array_agg(app.full_name(u) order by lower(app.full_name(u))) filter (where u.id is not null),
    'outside_people', nullif(count(*) filter (where r.outside_email is not null), 0),
    'outside_domains', array_agg(distinct split_part(r.outside_email, '@', 2)) filter (where r.outside_email is not null)))
  from public.email_recipients r left join public.users u on u.id = r.user_id where r.report_schedule_id = schedule;
$$;

------------------------------------------------------------------------------------------------------- scheduled reports

-- The next time after a moment: every day at 08:00, Mondays at 08:30 or the first of the month at 08:00, by the clock of
-- the person who set it up.
create function app.next_report_at(repeats text, zone text, since timestamptz) returns timestamptz
language sql stable set search_path = '' as $$
  select min(t.at) from (
    select case repeats
      when 'daily' then (d::date + time '08:00') at time zone zone
      when 'weekly' then (date_trunc('week', d)::date + time '08:30') at time zone zone
      else (date_trunc('month', d)::date + time '08:00') at time zone zone end as at
    from generate_series((since at time zone zone)::date::timestamp, (since at time zone zone)::date + 32, interval '1 day') d) t
  where t.at > since;
$$;

-- The days that it is about: yesterday, the last whole week, or the last whole month.
create function app.report_period(repeats text, today date) returns daterange
language sql immutable set search_path = '' as $$
  select case repeats when 'daily' then daterange(today - 1, today)
    when 'weekly' then daterange(date_trunc('week', today)::date - 7, date_trunc('week', today)::date)
    else daterange((date_trunc('month', today) - interval '1 month')::date, date_trunc('month', today)::date) end;
$$;

create function app.schedule_details(schedule public.report_schedules) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('report', schedule.report, 'repeats', schedule.repeats, 'format', schedule.format) || app.recipients_told(schedule.id);
$$;

create function public.schedule_save(id uuid, report text, repeats text, format text, recipients jsonb) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('reports.schedule');
  made public.report_schedules;
begin
  perform app.need(schedule_save.id is not null, 'id');
  perform app.need(coalesce(report = any (app.reports_of(me)), false), 'report');
  perform app.need(coalesce(repeats in ('daily', 'weekly', 'monthly'), false), 'repeats');
  perform app.need(coalesce(format in ('xlsx', 'pdf'), false), 'format');
  perform pg_advisory_xact_lock(hashtextextended('schedules ' || me.id, 0));
  if exists (select from public.report_schedules s where s.id = schedule_save.id) then
    return;
  elsif (select count(*) from public.report_schedules s where s.entity_id = me.entity_id and s.owner_id = me.id) >= 20 then
    raise exception 'too_many';
  end if;
  insert into public.report_schedules (id, entity_id, owner_id, report, format, repeats, next_at)
    values (schedule_save.id, me.entity_id, me.id, schedule_save.report, schedule_save.format, schedule_save.repeats,
      app.next_report_at(schedule_save.repeats, coalesce(app.zone_of(me.id, null), 'Asia/Kolkata'), now())) returning * into made;
  perform app.save_recipients(me, recipients, null, made.id);
  perform app.write_audit(me.entity_id, me.id, 'Report scheduled', 'report', made.id, null, app.schedule_details(made), made.report);
end $$;

-- Someone's own schedules. Whoever sees the whole company sees and removes those of everyone.
create function app.my_schedules(me public.users) returns setof public.report_schedules
language sql stable set search_path = '' as $$
  select s.* from public.report_schedules s where s.entity_id = me.entity_id and (s.owner_id = me.id or (select app.sees_all(me)));
$$;

create function public.schedule_remove(id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('reports.schedule');
  gone public.report_schedules;
begin
  select s.* into gone from app.my_schedules(me) s where s.id = schedule_remove.id;
  if gone.id is null then
    raise exception 'not_found';
  end if;
  perform app.write_audit(me.entity_id, me.id, 'Report schedule removed', 'report', gone.id, app.schedule_details(gone), null, gone.report);
  delete from public.report_schedules s where s.id = gone.id;
end $$;

create function public.schedules_page() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('reports.schedule');
begin
  return jsonb_build_object('reports', app.reports_of(me),
    'me', (select jsonb_build_object('id', me.id, 'name', app.full_name(me), 'email', l.email) from public.user_logins l where l.user_id = me.id),
    'schedules', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'report', s.report, 'repeats', s.repeats, 'format', s.format,
        'owner', case when s.owner_id <> me.id then app.full_name(o) end, 'next_at', s.next_at, 'to', r.names) order by s.created_at, s.id), '[]')
      from app.my_schedules(me) s join public.users o on o.id = s.owner_id
      cross join lateral (select jsonb_agg(coalesce(app.full_name(u), e.outside_email) order by u.id is null, lower(app.full_name(u)), e.outside_email) as names
        from public.email_recipients e left join public.users u on u.id = e.user_id where e.report_schedule_id = s.id) r));
end $$;

-- Whoever leaves gets nothing more, also when someone added them by their address. A schedule ends with the person whose
-- eyes it uses, or when nobody is left on it.
create function app.drop_recipient() returns trigger
language plpgsql set search_path = '' as $$
declare
  theirs constant uuid[] := array(select r.id from public.email_recipients r where r.entity_id = new.entity_id
    and (r.user_id = new.id or r.outside_email = (select l.email from public.user_logins l where l.user_id = new.id)));
  gone public.report_schedules;
begin
  for gone in select s.* from public.report_schedules s where s.entity_id = new.entity_id and (s.owner_id = new.id
      or (exists (select from public.email_recipients r where r.report_schedule_id = s.id and r.id = any (theirs))
        and not exists (select from public.email_recipients r where r.report_schedule_id = s.id and r.id <> all (theirs))))
    order by s.id
  loop
    perform app.write_audit(gone.entity_id, app.my_user_id(), 'Report schedule removed', 'report', gone.id, app.schedule_details(gone), null, gone.report);
    delete from public.report_schedules s where s.id = gone.id;
  end loop;
  delete from public.email_recipients r where r.id = any (theirs);
  return null;
end $$;
create trigger drop_recipient after update of status on public.users
  for each row when (new.status = 'deactivated' and old.status <> 'deactivated') execute function app.drop_recipient();

-- Each minute: asks for the files that are due. The worker for large reports makes them. A company that is locked gets none.
create function app.job_report_schedules() returns text
language plpgsql volatile set search_path = '' as $$
declare
  due public.report_schedules;
  owner public.users;
  zone text;
  days daterange;
begin
  for due in select s.* from public.report_schedules s where s.next_at <= now() order by s.next_at, s.id limit 100 for update skip locked loop
    select u.* into owner from public.users u where u.id = due.owner_id;
    if not due.report = any (app.reports_of(owner)) or not app.role_may(app.role_of(owner.id), 'reports.schedule') then
      perform app.write_audit(due.entity_id, null, 'Report schedule removed', 'report', due.id, app.schedule_details(due), null, due.report);
      delete from public.report_schedules s where s.id = due.id;
      continue;
    end if;
    zone := coalesce(app.zone_of(owner.id, null), 'Asia/Kolkata');
    days := app.report_period(due.repeats, (now() at time zone zone)::date);
    update public.report_schedules s set next_at = app.next_report_at(due.repeats, zone, now()), sent_to = greatest(s.sent_to, upper(days) - 1)
      where s.id = due.id;
    continue when due.sent_to >= upper(days) - 1 or (select e.status from public.entities e where e.id = due.entity_id) <> 'active';
    insert into public.export_jobs (id, entity_id, asked_by, report, format, filters, is_scheduled, schedule_id)
      values (gen_random_uuid(), due.entity_id, owner.id, due.report, due.format,
        jsonb_build_object('from', lower(days), 'to', upper(days) - 1), true, due.id);
  end loop;
  return null;
end $$;
insert into app.jobs (name) values ('report_schedules');

-- As before, with the kind of file. What people asked for themselves comes before what goes out by itself.
create or replace function public.export_take() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  job public.export_jobs;
begin
  select j.* into job from public.export_jobs j where j.state = 'waiting' and coalesce(j.busy_until < now(), true) and j.tries < 3
    order by j.is_scheduled, j.created_at limit 1 for update skip locked;
  if job.id is null then
    return null;
  end if;
  -- A file that an earlier try left is deleted.
  insert into app.old_files (path, delete_after) select job.file_path, now() + interval '10 minutes' where job.file_path is not null
    on conflict do nothing;
  update public.export_jobs j set tries = j.tries + 1, busy_until = now() + interval '5 minutes',
      file_path = format('%s/exports/%s.%s', j.entity_id, gen_random_uuid(), j.format)
    where j.id = job.id returning j.* into job;
  return jsonb_build_object('id', job.id, 'report', job.report, 'format', job.format, 'path', job.file_path, 'rows', job.row_count,
    'from', job.filters -> 'from', 'to', job.filters -> 'to', 'now', clock_timestamp(),
    'time_zone', coalesce(app.zone_of(job.asked_by, null), 'Asia/Kolkata'),
    'company', (select e.name from public.entities e where e.id = job.entity_id),
    'words', (select coalesce(jsonb_agg(jsonb_build_object('word', t.word, 'singular', t.singular, 'plural', t.plural)), '[]')
      from public.terminology t where t.entity_id = job.entity_id));
end $$;

-- As before for the person who asked. A scheduled one goes to everyone who is on its schedule now: the others in the company
-- open it after they sign in, and an outside address gets a link of its own. Each send to one is in the audit trail.
create or replace function public.export_done(job uuid, path text, bytes bigint) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  done public.export_jobs;
  reader record;
  token text;
  about jsonb;
begin
  update public.export_jobs j set state = 'ready', bytes = export_done.bytes, ready_at = now(), busy_until = null,
      ends_at = now() + case when j.is_scheduled then interval '7 days' else interval '24 hours' end,
      readers = array(select r.user_id from public.email_recipients r where r.report_schedule_id = j.schedule_id and r.user_id is not null)
    where j.id = export_done.job and j.state = 'waiting' and j.file_path = export_done.path returning j.* into done;
  if done.id is null then
    return;
  end if;
  about := jsonb_build_object('name', done.report);
  if not done.is_scheduled then
    perform app.notify(done.asked_by, 'report_ready', about, '/rep-file-' || done.id);
    return;
  end if;
  about := about || jsonb_build_object('days', 7, 'from', done.filters -> 'from', 'to', done.filters -> 'to');
  for reader in select r.id, r.user_id, r.outside_email from public.email_recipients r where r.report_schedule_id = done.schedule_id order by r.created_at, r.id loop
    if reader.user_id is not null then
      perform app.notify(reader.user_id, 'report_ready', about, '/rep-file-' || done.id);
    elsif app.message_is_on(done.entity_id, 'report.scheduled', 'email') then
      token := encode(extensions.gen_random_bytes(32), 'hex');
      insert into app.file_links (token_hash, recipient_id, job_id, ends_at) values (app.fingerprint(token), reader.id, done.id, done.ends_at);
      perform app.send_outside(done.entity_id, reader.outside_email, 'report_ready', about, '/shared/' || token);
      perform app.write_audit(done.entity_id, done.asked_by, 'Report sent outside', 'report', done.id, null,
        jsonb_build_object('format', done.format, 'from', done.filters -> 'from', 'to', done.filters -> 'to',
          'outside_domain', split_part(reader.outside_email, '@', 2)), done.report);
    end if;
  end loop;
end $$;

-- Where a finished file is: for the person who asked for it, while they may still open that report, and for a colleague to
-- whom the schedule sent it.
create or replace function public.export_open(id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.users;
begin
  select u.* into me from public.users u where u.id = app.my_user_id();
  return (select jsonb_build_object('path', j.file_path, 'report', j.report, 'format', j.format,
      'made_on', (j.ready_at at time zone coalesce(app.zone_of(me.id, null), 'Asia/Kolkata'))::date)
    from public.export_jobs j where j.id = export_open.id and j.entity_id = me.entity_id and j.state = 'ready' and j.ends_at > now()
      and (me.id = any (j.readers) or j.asked_by = me.id and j.report = any (app.reports_of(me))));
end $$;

-- The same for a link that went to an address outside the company. The link is the key.
create function public.export_shared(token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('path', j.file_path, 'report', j.report, 'format', j.format,
      'made_on', (j.ready_at at time zone coalesce(app.zone_of(j.asked_by, null), 'Asia/Kolkata'))::date)
  from app.file_links k join public.export_jobs j on j.id = k.job_id join public.entities e on e.id = j.entity_id
  where k.token_hash = app.fingerprint(export_shared.token) and k.ends_at > now() and j.state = 'ready' and j.ends_at > now() and e.status = 'active';
$$;

-- As before, but what goes out by itself doesn't take one of a person's three places.
create or replace function public.report_make(id uuid, report text, filters jsonb) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('reports.view');
  answer jsonb;
begin
  perform app.need(report_make.id is not null, 'id');
  perform app.need(jsonb_typeof(coalesce(filters, '{}')) = 'object' and char_length(filters::text) < 2000, 'filters');
  -- It says no to a report or a filter that isn't theirs, before anything is promised.
  answer := app.run_report(me, report, filters, 0, 0);
  if (answer ->> 'found')::int > app.most_file_rows() then
    raise exception 'too_many_rows';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('export ' || me.id, 0));
  if exists (select from public.export_jobs j where j.id = report_make.id) then
    return;
  elsif (select count(*) from public.export_jobs j where j.entity_id = me.entity_id and j.asked_by = me.id and j.state = 'waiting'
      and not j.is_scheduled) >= 3
  then
    raise exception 'too_many';
  end if;
  -- With its days, so that they are still the same after midnight.
  insert into public.export_jobs (id, entity_id, asked_by, report, row_count, filters)
    values (report_make.id, me.entity_id, me.id, report_make.report, (answer ->> 'found')::int,
      coalesce(report_make.filters, '{}') || jsonb_build_object('from', answer -> 'from', 'to', answer -> 'to'));
  perform app.write_audit(me.entity_id, me.id, 'Report downloaded', 'report', null, null,
    coalesce(filters, '{}') || app.chosen_names(me.entity_id, filters), report || ' · xlsx');
end $$;

-- As before. A scheduled report that couldn't be made is told to the person who set it up.
create or replace function app.job_exports() returns text
language plpgsql volatile set search_path = '' as $$
declare
  one public.export_jobs;
begin
  for one in select j.* from public.export_jobs j
    where (j.state = 'ready' and j.ends_at <= now()) or (j.state = 'waiting' and j.tries >= 3 and j.busy_until < now())
    order by j.id limit 100 for update skip locked
  loop
    insert into app.old_files (path, delete_after) values (one.file_path, now()) on conflict do nothing;
    update public.export_jobs j set state = case when one.state = 'ready' then 'ended' else 'failed' end, busy_until = null where j.id = one.id;
    if one.state = 'waiting' then
      perform app.notify(one.asked_by, 'report_failed', jsonb_build_object('name', one.report), '/report-' || one.report);
    end if;
  end loop;
  delete from app.file_links k where k.ends_at < now();
  -- What was typed into a spreadsheet and never imported.
  delete from public.import_jobs i where i.state = 'previewed' and i.created_at < now() - interval '1 day';
  return null;
end $$;

---------------------------------------------------------------------------------------------------------------- import

-- A spreadsheet that someone chose. Its rows are kept until they are imported, for a day at most, so that what is imported
-- is what the preview showed.
create table public.import_jobs (
  id uuid primary key,
  entity_id uuid not null references public.entities (id),
  asked_by uuid not null,
  kind text not null check (kind in ('users', 'pcs', 'tasks', 'apps')),
  state text not null default 'previewed' check (state in ('previewed', 'done')),
  rows jsonb,
  found int not null,
  good int not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((state = 'previewed') = (rows is not null)),
  foreign key (entity_id, asked_by) references public.users (entity_id, id)
);
create index import_jobs_asked_by on public.import_jobs (entity_id, asked_by, created_at);
create trigger touch before update on public.import_jobs for each row execute function app.touch();
alter table public.import_jobs enable row level security;
create policy import_jobs_read on public.import_jobs for select to authenticated
  using (entity_id = (select app.my_entity_id()) and asked_by = (select app.my_user_id()));
grant select (id, entity_id, asked_by, kind, state, found, good, created_at) on public.import_jobs to authenticated;

-- What someone may import, each with the right that its own page asks for.
create function app.imports_of() returns text[]
language sql stable set search_path = '' as $$
  select case when app.can('masters.manage') then array(select k.name from (values
    (1, 'users', true), (2, 'pcs', app.can('pcs.manage')), (3, 'tasks', app.can('work.manage') and (app.work_person(app.my_user_id())).id is not null),
    (4, 'apps', app.can('profiles.manage'))) k (place, name, opens) where k.opens order by k.place) else '{}' end;
$$;

-- The one record that a cell names. A name that nobody has, or more than one has, is a problem of its own.
create function app.only_one(box text, ids uuid[]) returns uuid
language plpgsql immutable set search_path = '' as $$
begin
  if coalesce(cardinality(ids), 0) = 0 then
    raise exception 'unknown: %', box;
  elsif cardinality(ids) > 1 then
    raise exception 'several: %', box;
  end if;
  return ids[1];
end $$;

-- For the names in a spreadsheet: without it each row reads everyone in the company.
create index users_by_name on public.users (entity_id, lower(trim(first_name || ' ' || last_name)));

-- A person by username, or by name when only one has it.
create function app.person_named(customer uuid, box text, typed text) returns uuid
language plpgsql stable set search_path = '' as $$
declare
  by_login constant uuid := (select l.user_id from public.user_logins l join public.users u on u.id = l.user_id and u.status <> 'deactivated'
    where l.entity_id = customer and l.username = lower(typed));
begin
  return coalesce(by_login, app.only_one(box, array(select u.id from public.users u where u.entity_id = customer and u.status <> 'deactivated'
    and lower(trim(u.first_name || ' ' || u.last_name)) = lower(typed) limit 2)));
end $$;

create function app.area_named(customer uuid, location_name text, area_name text) returns uuid
language plpgsql stable set search_path = '' as $$
declare
  location uuid;
begin
  perform app.need(area_name <> '', 'area');
  if location_name <> '' then
    location := app.only_one('location', array(select l.id from public.locations l where l.entity_id = customer and l.is_active
      and lower(l.name) = lower(location_name) limit 2));
  end if;
  return app.only_one('area', array(select a.id from public.areas a join public.locations l on l.id = a.location_id and l.is_active
    where a.entity_id = customer and a.is_active and lower(a.name) = lower(area_name) and (location is null or a.location_id = location) limit 2));
end $$;

create function app.yes_or_no(box text, typed text) returns boolean
language plpgsql immutable set search_path = '' as $$
begin
  perform app.need(lower(typed) in ('', 'yes', 'no', 'y', 'n'), box);
  return lower(typed) in ('yes', 'y');
end $$;

-- As before, and also for a company without any team: there "null = any" is false, so its own list was never found.
create or replace function app.list_editor(team uuid) returns public.users
language plpgsql set search_path = '' as $$
declare
  me constant public.users := app.need_right('profiles.manage');
begin
  if team is not null and not team = any (app.my_team_ids()) then
    raise exception 'not_found';
  end if;
  if (app.hit('lists ' || me.id, 200, interval '10 minutes', interval '1 minute')).wait_seconds > 0 then
    raise exception 'too_many_tries';
  end if;
  perform from public.entities e where e.id = me.entity_id for no key update;
  return me;
end $$;

-- One row of a spreadsheet, saved by the same function as its form. It answers what still has to be done for it.
create function app.import_row(me public.users, kind text, cells jsonb, link_hash text) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  c constant jsonb := (select coalesce(jsonb_object_agg(k, trim(v)), '{}') from jsonb_each_text(cells) e (k, v));
  name constant text := coalesce(c ->> 'name', '');
  mode constant text := lower(coalesce(c ->> 'mode', ''));
  pc_use constant text := translate(lower(coalesce(c ->> 'use', '')), '- ', '__');
  owned_by text := lower(coalesce(c ->> 'ownership', ''));
  accounts text[];
  person uuid;
  pc public.pcs;
begin
  if kind = 'users' then
    perform app.need(name <> '', 'name');
    return public.user_create(jsonb_build_object('first_name', split_part(name, ' ', 1), 'last_name', trim(substr(name, char_length(split_part(name, ' ', 1)) + 1)),
      'username', c ->> 'username', 'email', c ->> 'email', 'employee_id', c ->> 'employee_id', 'title', c ->> 'title', 'mobile', c ->> 'mobile',
      'mode', mode, 'has_work_login', app.yes_or_no('work_login', coalesce(c ->> 'work_login', '')),
      'role_id', app.only_one('role', array(select r.id from public.roles r where r.entity_id = me.entity_id and lower(r.name) = lower(c ->> 'role') limit 2)),
      'area_id', app.area_named(me.entity_id, coalesce(c ->> 'location', ''), coalesce(c ->> 'area', '')),
      'manager_id', case when coalesce(c ->> 'manager', '') <> '' then app.person_named(me.entity_id, 'manager', c ->> 'manager') end,
      'team_ids', (select coalesce(jsonb_agg(app.only_one('teams', array(select t.id from public.teams t where t.entity_id = me.entity_id
          and lower(t.name) = lower(trim(n)) limit 2))), '[]')
        from regexp_split_to_table(coalesce(c ->> 'teams', ''), '[;,]') n where trim(n) <> '')), link_hash);
  elsif kind = 'pcs' then
    perform app.need(name <> '', 'name');
    perform app.need(pc_use in ('personal', 'multi_user', 'shared'), 'use');
    perform app.need(owned_by in ('', 'company', 'employee'), 'ownership');
    if coalesce(c ->> 'person', '') <> '' then
      person := app.person_named(me.entity_id, 'person', c ->> 'person');
    end if;
    perform app.need(person is not null or pc_use <> 'personal', 'person');
    select p.* into pc from public.pcs p where p.id = app.only_one('name', array(select q.id from public.pcs q
      where q.entity_id = me.entity_id and q.removed_at is null and (lower(q.number) = lower(name) or lower(q.windows_name) = lower(name)) limit 2));
    -- An empty cell changes nothing: an employee's own PC stays theirs, and its private accounts stay private.
    owned_by := coalesce(nullif(owned_by, ''), pc.ownership, 'company');
    accounts := array(select trim(n) from regexp_split_to_table(coalesce(c ->> 'work_accounts', ''), '[;,]') n where trim(n) <> '');
    if cardinality(accounts) = 0 and owned_by = 'employee' then
      accounts := array(select a.name from public.pc_accounts a where a.pc_id = pc.id and a.is_work_account);
    end if;
    perform public.pc_assign(pc.id, pc_use, owned_by, person,
      case when pc_use <> 'personal' then app.area_named(me.entity_id, coalesce(c ->> 'location', ''), coalesce(c ->> 'area', '')) end, accounts);
    return null;
  end if;
  if coalesce(c ->> 'assignee', '') <> '' then
    person := app.person_named(me.entity_id, 'assignee', c ->> 'assignee');
  end if;
  perform app.need(coalesce(c ->> 'estimate', '') ~ '^([0-9]{1,5}([.][0-9]{1,2})?)?$', 'estimate');
  return jsonb_build_object('code', public.task_save(gen_random_uuid(), jsonb_build_object('title', c ->> 'title', 'assignee_id', person,
    'due_on', nullif(c ->> 'due', ''), 'estimate_min', round(nullif(c ->> 'estimate', '')::numeric * 60)::int::text,
    'project_id', app.only_one('project', array(select p.id from public.projects p where p.entity_id = me.entity_id and p.archived_at is null
      and lower(p.code) = lower(c ->> 'project') and p.id in (select app.project_ids_seen_by(me.id))))), true));
end $$;

-- Saves every row that can be saved, and says what is wrong with each of the others. A `trial` leaves nothing behind.
create function app.import_rows(me public.users, kind text, rows jsonb, link_hashes text[], trial boolean) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  one record;
  problems jsonb := '[]';
  made jsonb := '[]';
  saved int := 0;
  answer jsonb;
  why text;
  rule text;
  told record;
begin
  begin
    -- One note for each person at the end, however many tasks they got.
    perform set_config('app.one_note_later', 'on', true);
    if kind = 'apps' then
      answer := public.profile_import(null, rows);
      saved := (answer ->> 'saved')::int;
      problems := (select coalesce(jsonb_agg(jsonb_build_object('row', p -> 'row', 'why', 'invalid: ' || (p ->> 'why')) order by n), '[]')
        from jsonb_array_elements(answer -> 'problems') with ordinality x (p, n));
    else
      for one in select r, n from jsonb_array_elements(rows) with ordinality x (r, n) order by n loop
        begin
          answer := app.import_row(me, kind, one.r - 'row', link_hashes[one.n]);
          saved := saved + 1;
          if answer is not null then
            made := made || (answer || jsonb_build_object('at', one.n));
          end if;
        exception
          when unique_violation then
            get stacked diagnostics rule = constraint_name;
            problems := problems || jsonb_build_object('row', one.r -> 'row', 'why', app.taken_box(rule));
          when raise_exception then
            get stacked diagnostics why = message_text, rule = pg_exception_detail;
            if why = 'forbidden' then
              raise;
            end if;
            problems := problems || jsonb_build_object('row', one.r -> 'row', 'why', case when why = 'invalid' then 'invalid: ' || rule else why end);
        end;
      end loop;
    end if;
    perform set_config('app.one_note_later', '', true);
    if trial then
      raise exception 'only_a_trial';
    end if;
  exception when raise_exception then
    if sqlerrm <> 'only_a_trial' then
      raise;
    end if;
  end;
  if kind = 'tasks' and not trial then
    for told in
      select t.assignee_id as person, p.code, p.name, count(*) as tasks, min(t.code) as first_code, min(t.title) as title, min(t.due_on) as due_on
      from public.tasks t join public.projects p on p.id = t.project_id
      where t.entity_id = me.entity_id and t.code in (select m ->> 'code' from jsonb_array_elements(made) m) and t.assignee_id <> me.id group by 1, 2, 3
    loop
      perform app.notify(told.person, case when told.tasks = 1 then 'task_assigned' else 'tasks_assigned' end,
        case when told.tasks = 1 then jsonb_build_object('code', told.first_code, 'title', told.title, 'due_on', told.due_on, 'by', app.full_name(me))
          else jsonb_build_object('count', told.tasks, 'code', told.code, 'name', told.name, 'by', app.full_name(me)) end,
        case when told.tasks = 1 then '/task-' || told.first_code else '/project-' || told.code end);
    end loop;
  end if;
  return jsonb_build_object('good', saved, 'problems', problems, 'made', made);
end $$;

-- As before, but an import tells each person once.
create or replace function app.tell_assignee(me public.users, task public.tasks) returns void
language plpgsql set search_path = '' as $$
begin
  if task.assignee_id is distinct from me.id and task.assignee_id is not null and coalesce(current_setting('app.one_note_later', true), '') = '' then
    perform app.notify(task.assignee_id, 'task_assigned',
      jsonb_build_object('code', task.code, 'title', task.title, 'due_on', task.due_on, 'by', app.full_name(me)),
      '/task-' || task.code);
  end if;
end $$;

create function app.need_import(kind text) returns public.users
language plpgsql stable set search_path = '' as $$
begin
  if not coalesce(kind = any (app.imports_of()), false) then
    raise exception 'forbidden';
  end if;
  return app.need_right('masters.manage');
end $$;

create function public.import_choices() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.need_right('masters.manage');
  return to_jsonb(app.imports_of());
end $$;

-- Tries the rows without keeping anything, and says row by row what is wrong. `rows` hold the number that each has in the file.
-- 500 users take a few seconds, so both may take longer than the 8 seconds of any other question.
create function public.import_preview(id uuid, kind text, rows jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' set statement_timeout = '60s' as $$
declare
  me constant public.users := app.need_import(kind);
  answer jsonb;
begin
  perform app.need(import_preview.id is not null, 'id');
  perform app.need(coalesce(jsonb_typeof(rows) = 'array' and jsonb_array_length(rows) > 0, false), 'rows');
  if jsonb_array_length(rows) > 500 or octet_length(rows::text) > 2000000 then
    raise exception 'too_many_rows';
  end if;
  if (app.hit('import ' || me.id, 20, interval '10 minutes', interval '10 minutes')).wait_seconds > 0 then
    raise exception 'too_many_tries';
  end if;
  answer := app.import_rows(me, kind, rows, array(select app.fingerprint(gen_random_uuid()::text) from generate_series(1, jsonb_array_length(rows))), true);
  delete from public.import_jobs i where i.entity_id = me.entity_id and i.asked_by = me.id and i.state = 'previewed';
  insert into public.import_jobs (id, entity_id, asked_by, kind, rows, found, good)
    values (import_preview.id, me.entity_id, me.id, import_preview.kind, import_preview.rows, jsonb_array_length(rows), (answer ->> 'good')::int);
  -- It says which usernames and emails are taken anywhere in DayDesk, so it leaves a trace.
  if kind = 'users' then
    perform app.write_audit(me.entity_id, me.id, 'Spreadsheet checked', 'import', import_preview.id, null,
      jsonb_build_object('rows', jsonb_array_length(rows), 'good', answer -> 'good'), kind);
  end if;
  return jsonb_build_object('found', jsonb_array_length(rows), 'good', answer -> 'good', 'problems', answer -> 'problems');
end $$;

-- Imports the good rows of a preview, once. For users it answers whom to invite: `link_hashes` has the fingerprint of a
-- link for each row, in their order.
create function public.import_commit(id uuid, link_hashes text[] default '{}') returns jsonb
language plpgsql volatile security definer set search_path = '' set statement_timeout = '60s' as $$
declare
  job public.import_jobs;
  me public.users;
  answer jsonb;
begin
  select i.* into job from public.import_jobs i where i.id = import_commit.id and i.asked_by = app.my_user_id() for update;
  if job.id is null then
    raise exception 'not_found';
  end if;
  me := app.need_import(job.kind);
  if job.state = 'done' then
    raise exception 'already_added';
  end if;
  perform app.need(job.kind <> 'users' or coalesce(cardinality(link_hashes), 0) = job.found, 'links');
  answer := app.import_rows(me, job.kind, job.rows, link_hashes, false);
  update public.import_jobs i set state = 'done', rows = null, good = (answer ->> 'good')::int where i.id = job.id;
  perform app.write_audit(me.entity_id, me.id, 'Spreadsheet imported', 'import', job.id, null,
    jsonb_build_object('rows', job.found, 'imported', answer -> 'good'), job.kind);
  return jsonb_build_object('good', answer -> 'good', 'found', job.found, 'problems', answer -> 'problems', 'company', (select e.name from public.entities e where e.id = me.entity_id),
    'invite', (select coalesce(jsonb_agg(jsonb_build_object('at', m -> 'at', 'email', m -> 'email', 'first_name', m -> 'first_name')), '[]')
      from jsonb_array_elements(answer -> 'made') m where m ->> 'email' is not null));
end $$;

grant execute on function public.email_people(text, uuid[]), public.schedule_save(uuid, text, text, text, jsonb), public.schedule_remove(uuid),
  public.schedules_page(), public.import_choices(), public.import_preview(uuid, text, jsonb), public.import_commit(uuid, text[]) to authenticated;
grant execute on function public.export_shared(text) to service_role;
