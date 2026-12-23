-- M5: screenshots. The pictures are in the private file store; here is what each one is, who may open it, and which files
-- have to go. A PC asks for a place, puts the picture there by itself, and then says that it is done.

create table public.screenshots (
  id uuid not null default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  pc_id uuid not null,
  person_id uuid,
  location_id uuid not null,
  area_id uuid not null,
  taken_at timestamptz not null,
  screen_no int not null check (screen_no between 1 and 16),
  file_path text not null,
  thumb_path text not null,
  bytes int not null check (bytes > 0),
  reason text not null check (reason in ('schedule', 'rule', 'on_demand')),
  is_blurred boolean not null default false,
  blur_reason text check (is_blurred or blur_reason is null),
  created_at timestamptz not null default now(),
  primary key (entity_id, id, taken_at),
  foreign key (entity_id, pc_id) references public.pcs (entity_id, id) on delete cascade,
  foreign key (entity_id, person_id) references public.users (entity_id, id),
  foreign key (entity_id, location_id, area_id) references public.areas (entity_id, location_id, id)
) partition by range (taken_at);
comment on table public.screenshots is 'One row for each picture that arrived in the file store. Nobody deletes one: only its age does, or a minute that turns out to be Private time.';
comment on column public.screenshots.person_id is 'Empty on a Shared PC, and for a Windows account that isn''t matched yet.';
comment on column public.screenshots.blur_reason is 'Why someone blurred it afterwards. Empty when the PC blurred it, as its settings said.';
create index screenshots_person on public.screenshots (entity_id, person_id, taken_at);
create index screenshots_pc on public.screenshots (entity_id, pc_id, taken_at);
-- For the list of PCs that have pictures of nobody.
create index screenshots_nobody on public.screenshots (entity_id, pc_id, taken_at) where person_id is null;
create index screenshots_place on public.screenshots (entity_id, location_id, area_id);

create or replace function app.make_slices(first_month date, last_month date) returns void
language plpgsql set search_path = '' as $$
declare
  whole text;
  month date;
begin
  foreach whole in array array['activity_minutes', 'app_usage', 'screenshots'] loop
    for month in select generate_series(date_trunc('month', first_month), date_trunc('month', last_month), '1 month')::date loop
      if to_regclass(format('app.%I', whole || to_char(month, '_YYYY_MM'))) is null then
        execute format('create table app.%I partition of public.%I for values from (%L) to (%L)',
          whole || to_char(month, '_YYYY_MM'), whole, month || ' 00:00+00', (month + interval '1 month')::date || ' 00:00+00');
      end if;
    end loop;
  end loop;
end $$;
select app.make_slices(least(date '2026-12-01', current_date), (current_date + interval '2 months')::date);

alter table public.screenshots enable row level security;
create policy screenshots_read on public.screenshots for select to authenticated
  using (entity_id = (select app.my_entity_id())
    and (select app.can('monitoring.view')) and (select app.can('screenshots.view'))
    and case when person_id is null then area_id = any ((select app.my_scope_area_ids())::uuid[])
      else person_id = any ((select app.my_person_ids())::uuid[]) end);
grant select on public.screenshots to authenticated;

-- How long each kind is kept. M28 lets a customer choose; until then the time in 01-prd.md section 9.
create function app.kept_from(kind text) returns timestamptz
language sql stable set search_path = '' as $$
  select now() - case kind when 'screenshot' then interval '3 years' end;
$$;

----------------------------------------------------------------------------------------------------------- the files

create table app.uploads (
  id uuid primary key default gen_random_uuid(),
  pc_id uuid not null references public.pcs (id) on delete cascade,
  media_id uuid not null,
  kind text not null,
  file_path text not null,
  thumb_path text not null,
  row jsonb not null,
  started_at timestamptz not null default now(),
  done_at timestamptz,
  unique (pc_id, media_id)
);
comment on table app.uploads is 'Files that a PC asked a place for. Kept for as long as the PC could send the same one again.';
create index uploads_age on app.uploads (started_at);

create table app.old_files (
  path text primary key,
  delete_after timestamptz not null
);
comment on table app.old_files is 'Files that nothing points to any more, until the clean-up step has deleted them from the store.';
create index old_files_due on app.old_files (delete_after);

create table app.blurs (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id) on delete cascade,
  screenshot_id uuid not null,
  by_user uuid not null references public.users (id) on delete cascade,
  reason text not null,
  file_path text not null,
  thumb_path text not null,
  started_at timestamptz not null default now()
);
comment on table app.blurs is 'A blur that began. The server makes the blurred copy, and its row goes when that copy has taken the picture''s place.';
create index blurs_entity on app.blurs (entity_id);
create index blurs_user on app.blurs (by_user);

-- Customer, PC, month and a name that nobody can guess.
create function app.new_path(customer uuid, pc uuid, at timestamptz, ending text) returns text
language sql volatile set search_path = '' as $$
  select format('%s/%s/%s/%s.%s', customer, pc, to_char(at at time zone 'UTC', 'YYYY-MM'), gen_random_uuid(), ending);
$$;

create function app.is_private(pc uuid, customer uuid, at timestamptz) returns boolean
language sql stable set search_path = '' as $$
  select exists (select from public.activity_minutes m where m.entity_id = customer and m.pc_id = pc
    and m.minute_at = date_trunc('minute', at) and m.state = 'private');
$$;

-- A PC can send a picture before it sends the minute. When that minute is Private time, the picture goes. The files go after
-- the PC's upload link has surely ended.
create function app.drop_private_shots() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select from added where state = 'private') then
    with gone as (
      delete from public.screenshots s using added m
      where m.state = 'private' and s.entity_id = m.entity_id and s.pc_id = m.pc_id and s.taken_at >= m.minute_at
        and s.taken_at < m.minute_at + interval '1 minute' returning s.file_path, s.thumb_path)
    insert into app.old_files (path, delete_after)
      select p, now() + interval '10 minutes' from gone g cross join lateral unnest(array[g.file_path, g.thumb_path]) p
      on conflict do nothing;
  end if;
  return null;
end $$;
create trigger drop_private_shots after insert on public.activity_minutes referencing new table as added
  for each statement execute function app.drop_private_shots();

-- What the capture settings were before. A picture can arrive days after it was taken, and what counts is the setting of then.
create table app.capture_past (
  id bigint generated always as identity primary key,
  entity_id uuid not null references public.entities (id) on delete cascade,
  setting jsonb not null,
  until_at timestamptz not null
);
comment on table app.capture_past is 'Each earlier version of a row in capture_settings. It held from its updated_at until until_at.';
create index capture_past_until on app.capture_past (entity_id, until_at);

create function app.keep_capture() returns trigger
language plpgsql set search_path = '' as $$
begin
  insert into app.capture_past (entity_id, setting, until_at) values (old.entity_id, to_jsonb(old), now());
  return null;
end $$;
create trigger keep_past after update or delete on public.capture_settings for each row execute function app.keep_capture();

-- The setting that held at that moment on a PC while that person used it. A person's own comes before the PC's.
create function app.capture_at(pc public.pcs, person uuid, at timestamptz) returns public.capture_settings
language sql stable set search_path = '' as $$
  select s.* from (
    select c.* from (
      select n.* from public.capture_settings n where n.entity_id = pc.entity_id and n.updated_at <= at
      union all
      select r.* from app.capture_past p cross join lateral jsonb_populate_record(null::public.capture_settings, p.setting) r
        where p.entity_id = pc.entity_id and p.until_at > at and r.updated_at <= at) c
    where c.person_id = person or c.pc_id = pc.id or c.location_id = pc.location_id or c.pc_use = pc.pc_use
      or c.role_id = (select u.role_id from public.users u where u.id = person)
    union all
    select (jsonb_populate_record(null::public.capture_settings, jsonb_build_object('level', 'default',
      'shot_minutes', app.capture_default(pc.pc_use), 'blur', false, 'shots_off', false))).*) s
  order by array_position(array['person', 'pc', 'role', 'location', 'company', 'default'], s.level) limit 1;
$$;

create or replace function app.capture_for(pc public.pcs, person uuid) returns public.capture_settings
language sql stable set search_path = '' as $$
  select s.* from app.capture_at(pc, person, now()) s;
$$;

-- A place for one file. The same file gets the same place, for as long as it hasn't arrived.
create function public.device_upload_link(
  device_key text, media_id uuid, kind text, taken_at timestamptz, account text, screen_no int, bytes int, thumb_bytes int,
  is_blurred boolean, reason text
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  pc public.pcs := app.pc_of_key(device_key);
  known app.uploads;
  who record;
begin
  -- One a minute on four screens for a whole day comes to 5,760. After a week offline a PC needs some hours.
  if (app.hit('files ' || pc.id, 1500, interval '1 hour', interval '10 minutes')).wait_seconds > 0 then
    raise exception 'limit_reached';
  end if;
  if media_id is null or kind is distinct from 'screenshot' or not coalesce(reason in ('schedule', 'rule', 'on_demand')
      and screen_no between 1 and 16 and bytes between 1 and 10000000 and thumb_bytes between 1 and 200000
      and taken_at <= now() + interval '1 minute' and taken_at > now() - interval '10 days', false)
    or not app.may_record(pc) then
    raise exception 'invalid';
  end if;
  select * into who from app.credit(pc.id, account, taken_at);
  if who.location_id is null or app.is_private(pc.id, pc.entity_id, taken_at) then
    raise exception 'invalid';
  end if;
  -- The PC follows its settings. This is for one that missed a change, and gives it 2 minutes to hear of it.
  pc.location_id := who.location_id;
  if (select bool_and(s.shots_off or (s.blur and not coalesce(device_upload_link.is_blurred, false)))
      from unnest(array[taken_at, taken_at - interval '2 minutes']) moment
      cross join lateral app.capture_at(pc, who.person_id, moment) s) then
    raise exception 'invalid';
  end if;

  -- What it says the last time is what counts, because that is the file it sends.
  insert into app.uploads as u (pc_id, media_id, kind, file_path, thumb_path, row)
    values (pc.id, media_id, kind, app.new_path(pc.entity_id, pc.id, taken_at, 'webp'), app.new_path(pc.entity_id, pc.id, taken_at, 'webp'),
      jsonb_build_object('person_id', who.person_id, 'location_id', who.location_id, 'area_id', who.area_id,
        'taken_at', taken_at, 'screen_no', screen_no, 'bytes', bytes, 'reason', reason,
        'is_blurred', coalesce(is_blurred, false)))
    on conflict on constraint uploads_pc_id_media_id_key do update set row = excluded.row where u.done_at is null
    returning * into known;
  if known.id is null then
    return '{"done": true}';
  end if;
  return jsonb_build_object('done', false, 'path', known.file_path, 'thumb_path', known.thumb_path);
end $$;

-- The file is in its place. False when that place was given up in the meantime, so that the PC asks for a new one.
create function public.device_media_done(device_key text, media_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  pc constant public.pcs := app.pc_of_key(device_key);
  known app.uploads;
  shot public.screenshots;
begin
  select * into known from app.uploads u where u.pc_id = pc.id and u.media_id = device_media_done.media_id for update;
  if known.id is null then
    return '{"saved": false}';
  elsif known.done_at is null then
    shot := jsonb_populate_record(null::public.screenshots, known.row);
    if app.is_private(pc.id, pc.entity_id, shot.taken_at) then
      raise exception 'invalid';
    end if;
    insert into public.screenshots (id, entity_id, pc_id, person_id, location_id, area_id, taken_at, screen_no, file_path,
        thumb_path, bytes, reason, is_blurred)
      values (known.id, pc.entity_id, pc.id, shot.person_id, shot.location_id, shot.area_id, shot.taken_at, shot.screen_no,
        known.file_path, known.thumb_path, shot.bytes, shot.reason, shot.is_blurred);
    update app.uploads u set done_at = now() where u.id = known.id;
  end if;
  return '{"saved": true}';
end $$;

-- Each minute: files that a PC never finished within a day are given up, and go when the last link has ended. What did arrive is forgotten once the PC can't
-- send it again.
create function app.job_files() returns text
language sql volatile set search_path = '' as $$
  with given_up as (
    delete from app.uploads u where u.done_at is null and u.started_at < now() - interval '1 day' returning u.file_path, u.thumb_path)
  insert into app.old_files (path, delete_after)
    select p, now() + interval '10 minutes' from given_up g cross join lateral unnest(array[g.file_path, g.thumb_path]) p on conflict do nothing;
  delete from app.uploads u where u.started_at < now() - interval '11 days';
  delete from app.blurs b where b.started_at < now() - interval '1 day';
  select null::text;
$$;
insert into app.jobs (name) values ('files');

-- For the clean-up step alone, which holds the only key that can delete.
create function public.files_to_delete() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(f.path), '[]') from (
    select o.path from app.old_files o where o.delete_after <= now() order by o.delete_after, o.path limit 100) f;
$$;

create function public.files_deleted(paths text[]) returns void
language sql volatile security definer set search_path = '' as $$
  delete from app.old_files o where o.path = any (paths) and o.delete_after <= now();
$$;

----------------------------------------------------------------------------------------------------- looking at them

-- One person's day, or that of a PC whose pictures belong to nobody: how many each hour has, and one hour's pictures with
-- what was in front. Without `who` it is the first in the list. Nothing when the caller may not see them.
create function public.shots_day(who text, on_day date, hour int default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  choices jsonb;
  chosen jsonb;
  person uuid;
  pc public.pcs;
  zone text;
  hours tstzrange;
  setting public.capture_settings;
  expired boolean;
  chosen_hour int := shots_day.hour;
  answer jsonb;
begin
  if not (app.can('monitoring.view') and app.can('screenshots.view')) then
    raise exception 'forbidden';
  end if;
  select jsonb_agg(jsonb_build_object('key', c.key, 'name', c.name, 'id', c.id) order by c.rank, lower(c.name), c.key) into choices
  from (
    select 1 as rank, u.user_number as key, trim(u.first_name || ' ' || u.last_name) as name, u.id from public.users u
      where u.entity_id = customer and u.id = any (people)
        -- Someone who left isn't in the list, but their own page still leads here.
        and ((u.is_monitored and u.status <> 'deactivated') or u.user_number = who)
    union all
    select 2, p.number, p.number || ' · ' || p.windows_name, p.id from public.pcs p
      where p.entity_id = customer and ((p.person_id is null and p.pc_use is not null and p.area_id = any (places))
        -- It may have had another use, or stood elsewhere, on that day.
        or exists (select from public.screenshots s where s.entity_id = customer and s.pc_id = p.id and s.person_id is null
          and s.taken_at >= on_day - interval '1 day' and s.taken_at < on_day + interval '2 days'
          and s.area_id = any (places)))) c;
  if who is null then
    chosen := choices -> 0;
  else
    select c into chosen from jsonb_array_elements(choices) c where c ->> 'key' = who;
  end if;
  if chosen is null then
    -- Nobody to show, which is not the same as someone who can't be shown.
    return case when who is null then '{"choices": []}'::jsonb end;
  end if;

  select * into pc from public.pcs p where p.entity_id = customer and p.id = (chosen ->> 'id')::uuid;
  if pc.id is null then
    person := (chosen ->> 'id')::uuid;
    -- The settings can differ between a person's PCs. The one used last is the one that counts here.
    select * into pc from app.pcs_of(person) p order by p.last_seen_at desc nulls last, p.number limit 1;
  end if;
  zone := coalesce(app.zone_of(person, case when person is null then pc.id end), 'Asia/Kolkata');
  hours := app.hours_of(person, case when person is null then pc.id end, on_day);
  setting := app.capture_for(pc, person);
  expired := upper(hours) <= app.kept_from('screenshot');

  with shots as materialized (
    select s.*, extract(hour from s.taken_at at time zone zone)::int as hour from (
      select * from public.screenshots a where person is not null and a.entity_id = customer and a.person_id = person
        and a.taken_at >= lower(hours) and a.taken_at < upper(hours)
      union all
      select * from public.screenshots a where person is null and a.entity_id = customer and a.pc_id = pc.id and a.person_id is null
        and a.area_id = any (places) and a.taken_at >= lower(hours) and a.taken_at < upper(hours)) s
    where s.taken_at > app.kept_from('screenshot') and not app.is_private(s.pc_id, customer, s.taken_at)
  ),
  locked_minutes as (
    select m.pc_id, m.minute_at, m.minute_at - row_number() over (partition by m.pc_id order by m.minute_at) * interval '1 minute' as together
    from app.minutes_of(customer, person, case when person is null then pc.id end, hours) m
    where m.state = 'locked' and not setting.shots_off and not expired and (person is not null or m.area_id = any (places))
  ),
  -- Each hour's part of a stretch in which at least one picture was due.
  locked as (
    select min(g.minute_at) as from_at, count(*) as minutes, g.pc_id, g.hour
    from (select l.*, extract(hour from l.minute_at at time zone zone)::int as hour,
        count(*) over (partition by l.pc_id, l.together) as whole from locked_minutes l) g
    where g.whole >= setting.shot_minutes
    group by g.pc_id, g.hour, g.together
  ),
  at_hour as (
    select coalesce(chosen_hour, (select min(s.hour) from shots s), (select min(l.hour) from locked l)) as hour
    -- A day without any has no hour, whichever was asked for.
    where exists (select from shots) or exists (select from locked)
  ),
  shown as (
    select s.* from shots s, at_hour h where s.hour = h.hour order by s.taken_at, s.screen_no, s.id limit 500
  )
  select jsonb_build_object(
    'hour', (select h.hour from at_hour h),
    'hours', (select coalesce(jsonb_agg(jsonb_build_object('hour', c.hour, 'shots', c.shots) order by c.hour), '[]')
      from (select coalesce(s.hour, l.hour) as hour, count(s.id) as shots
        from shots s full join (select distinct k.hour from locked k) l on l.hour = s.hour group by 1) c),
    'screens', (select coalesce(jsonb_agg(jsonb_build_object('pc', c.number, 'screen', c.screen_no) order by c.number, c.screen_no), '[]')
      from (select distinct p.number, s.screen_no from shots s join public.pcs p on p.id = s.pc_id) c),
    'shots', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'at', s.taken_at, 'pc', p.number, 'screen', s.screen_no,
        'thumb_path', s.thumb_path, 'blurred', s.is_blurred,
        'idle', exists (select from public.activity_minutes m where m.entity_id = customer and m.pc_id = s.pc_id
          and m.minute_at = date_trunc('minute', s.taken_at) and m.state = 'idle'),
        'app', coalesce(f.site_host, f.app_name), 'title', f.window_title) order by s.taken_at, s.screen_no, s.id), '[]')
      from shown s join public.pcs p on p.id = s.pc_id
      left join lateral (select u.app_name, u.site_host, u.window_title from public.app_usage u
        where u.entity_id = customer and u.pc_id = s.pc_id and u.started_at <= s.taken_at
          and u.started_at > s.taken_at - interval '1 hour' and u.ended_at > s.taken_at and u.person_id is not distinct from s.person_id
        order by u.started_at desc limit 1) f on true),
    'locked', (select coalesce(jsonb_agg(jsonb_build_object('from', l.from_at, 'minutes', l.minutes, 'pc', p.number)
        order by l.from_at, p.number), '[]')
      from locked l join at_hour h on h.hour = l.hour join public.pcs p on p.id = l.pc_id)) into answer;

  return answer || jsonb_build_object(
    'choices', (select jsonb_agg(c - 'id') from jsonb_array_elements(choices) c),
    'key', chosen ->> 'key', 'name', chosen ->> 'name', 'time_zone', zone, 'expired', expired,
    'off', setting.shots_off, 'blur', setting.blur,
    -- Where a setting comes from is told to those who may see the settings.
    'setting', case when app.can('capture.view') and pc.id is not null then
      jsonb_build_object('level', setting.level, 'minutes', setting.shot_minutes, 'use', pc.pc_use,
        'location', (select l.name from public.locations l where l.id = pc.location_id)) end);
end $$;

-- Where the files are, for the server, which makes the short links. Only those that the caller may open: anything else is
-- left out, as if it didn't exist.
create function public.media_link(kind text, ids uuid[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
begin
  if kind is distinct from 'screenshot' then
    raise exception 'invalid';
  elsif not (app.can('monitoring.view') and app.can('screenshots.view')) then
    raise exception 'forbidden';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'path', s.file_path)), '[]')
    from public.screenshots s
    where s.entity_id = customer and s.id = any (ids[1:500]) and s.taken_at > app.kept_from('screenshot')
      and case when s.person_id is null then s.area_id = any (places) else s.person_id = any (people) end
      and not app.is_private(s.pc_id, customer, s.taken_at));
end $$;

------------------------------------------------------------------------------------------------------------ blurring

-- The first half: who, why, and where the blurred copy goes. The server makes the copy and then calls the second half, so
-- nobody can put another picture in the place of a screenshot.
create function public.screenshot_blur(screenshot uuid, reason text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('screenshots.view');
  why constant text := app.typed('reason', reason, 3, 300);
  shot public.screenshots;
  made app.blurs;
begin
  if app.my_role_base() <> 'super_admin' then
    raise exception 'forbidden';
  end if;
  select * into shot from public.screenshots s where s.entity_id = me.entity_id and s.id = screenshot
    and s.taken_at > app.kept_from('screenshot') and not s.is_blurred;
  if shot.id is null then
    raise exception 'not_found';
  end if;
  insert into app.blurs (entity_id, screenshot_id, by_user, reason, file_path, thumb_path)
    values (me.entity_id, shot.id, me.id, why, app.new_path(me.entity_id, shot.pc_id, shot.taken_at, 'webp'),
      app.new_path(me.entity_id, shot.pc_id, shot.taken_at, 'webp'))
    returning * into made;
  -- If the copy is never used, it goes.
  insert into app.old_files (path, delete_after)
    values (made.file_path, now() + interval '1 hour'), (made.thumb_path, now() + interval '1 hour');
  return jsonb_build_object('blur', made.id, 'path', shot.file_path, 'thumb_path', shot.thumb_path,
    'new_path', made.file_path, 'new_thumb_path', made.thumb_path);
end $$;

-- The second half, for the server alone. False when someone else was first.
create function public.screenshot_blurred(blur uuid, bytes int) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  made app.blurs;
  was public.screenshots;
begin
  delete from app.blurs b where b.id = blur returning * into made;
  select * into was from public.screenshots s where s.entity_id = made.entity_id and s.id = made.screenshot_id and not s.is_blurred
    for update;
  if was.id is null then
    return false;
  end if;
  update public.screenshots s set is_blurred = true, blur_reason = made.reason, file_path = made.file_path,
      thumb_path = made.thumb_path, bytes = screenshot_blurred.bytes
    where s.entity_id = was.entity_id and s.id = was.id;
  delete from app.old_files o where o.path in (made.file_path, made.thumb_path);
  -- The server deletes the original at once. It is deleted again when the PC's upload link, if any, has surely ended.
  insert into app.old_files (path, delete_after)
    values (was.file_path, now() + interval '10 minutes'), (was.thumb_path, now() + interval '10 minutes');
  perform app.write_audit(was.entity_id, made.by_user, 'Blur', 'screenshot', was.id, null, null,
    'Blurred one screenshot · reason: ' || made.reason);
  return true;
end $$;

grant execute on function
  public.device_upload_link(text, uuid, text, timestamptz, text, int, int, int, boolean, text),
  public.device_media_done(text, uuid) to anon;
grant execute on function public.shots_day(text, date, int), public.media_link(text, uuid[]),
  public.screenshot_blur(uuid, text) to authenticated;
grant execute on function public.files_to_delete(), public.files_deleted(text[]), public.screenshot_blurred(uuid, int)
  to service_role;
