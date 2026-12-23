-- M13: text read from screenshots and recordings, with a search (S12), and print jobs with an image of each page (S17).

create extension if not exists btree_gin with schema extensions;

-------------------------------------------------------------------------------------------------------- screen text

alter table public.screenshots add column screen_text text
  check (length(screen_text) <= 20000), add check (screen_text is null or not is_blurred);
alter table public.recordings add column screen_text text
  check (length(screen_text) <= 20000), add check (screen_text is null or state = 'saved');
comment on column public.screenshots.screen_text is 'What the PC read on it, one line for each line on the screen. Empty text: there was none to read. Nothing: it could not be read, or the picture is blurred.';
comment on column public.recordings.screen_text is 'What the PC read during the clip, each line once.';

-- The text has a right of its own, so the right to the pictures doesn't open it.
do $$
declare
  one text;
begin
  foreach one in array array['screenshots', 'recordings'] loop
    execute format('revoke select on public.%I from authenticated', one);
    execute (select format('grant select (%s) on public.%I to authenticated', string_agg(quote_ident(a.attname), ', ' order by a.attnum), one)
      from pg_attribute a where a.attrelid = format('public.%I', one)::regclass and a.attnum > 0 and not a.attisdropped
        and a.attname <> 'screen_text');
  end loop;
end $$;

-- The text goes with what it was read from: when a picture is blurred, and when a clip has to go because of Private time.
create function app.forget_text() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.screen_text := null;
  return new;
end $$;
create trigger forget_text before update on public.screenshots for each row when (new.is_blurred) execute function app.forget_text();
create trigger forget_text before update on public.recordings for each row when (new.state <> 'saved') execute function app.forget_text();

-- Letters and digits only, with one space between words. The same for what is searched and for what is typed. The signs that
-- belong to a letter in Hindi, Malayalam and other scripts of India stay with it.
create function app.plain_words(typed text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select trim(regexp_replace(lower(typed), '[^[:alnum:]\u0300-\u036f\u0900-\u0963\u0966-\u0dff\u200c\u200d]+', ' ', 'g'));
$$;
-- Each of the words once, for the index. It holds no more than the beginning of a very long one.
create function app.words_in(said text) returns tsvector
language sql immutable parallel safe cost 10000 set search_path = '' as $$
  select array_to_tsvector(array(select left(w.word, 60) from unnest(string_to_array(app.plain_words(said), ' ')) w (word) where w.word <> ''));
$$;
-- The hour in which something was, counted from 1970: the same in every time zone, so an index may hold it.
create function app.hour_of(at timestamptz) returns int
language sql immutable parallel safe cost 10000 set search_path = '' as $$
  select floor(extract(epoch from at) / 3600)::int;
$$;
create index screenshots_words on public.screenshots using gin (entity_id, app.hour_of(taken_at), app.words_in(screen_text))
  where screen_text is not null;
create index recordings_words on public.recordings using gin (entity_id, app.words_in(screen_text)) where screen_text is not null;

-- The newest 500 screenshots and clips on which these words stand, in this order, 50 at a time. The last word may be the
-- beginning of one. It looks back in steps that get longer, so a common word is found in the last hours and a rare one
-- in a few steps. After 1.5 seconds it takes no further step, and says how far it came.
create function public.screen_text_search(words text, page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  most constant int := 500;
  stop_at constant timestamptz := clock_timestamp() + interval '1.5 seconds';
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  typed constant text[] := (string_to_array(app.plain_words(left(words, 200)), ' '))[1:12];
  oldest constant timestamptz := app.kept_from('screenshot');
  oldest_clip constant timestamptz := app.kept_from('recording');
  -- Where it begins in the text as it was read, for the words around it.
  letter constant text := '[:alnum:]\u0300-\u036f\u0900-\u0963\u0966-\u0dff\u200c\u200d';
  as_read constant text := '(?<![' || letter || '])' || array_to_string(typed, '[^' || letter || ']+');
  -- All the words, which the index knows by itself. That they stand one after the other only the text tells.
  each_word constant tsquery := (select string_agg(quote_literal(left(t.word, 60)), ' & ' order by t.place) || ':*'
    from unnest(typed) with ordinality t (word, place) where t.word <> '')::tsquery;
  in_order constant text := ' ' || array_to_string(typed, ' ');
  one record;
  upto timestamptz := now() + interval '1 hour';
  since timestamptz;
  step interval := interval '2 hours';
  back_to timestamptz;
  hits jsonb[] := '{}';
begin
  if not (app.can('monitoring.view') and app.can('screen_text.view')) then
    raise exception 'forbidden';
  end if;
  if coalesce(typed[1], '') = '' then
    return '{"found": 0, "more": false, "back_to": null, "hits": []}';
  end if;
  while upto > oldest and cardinality(hits) <= most and back_to is null loop
    since := greatest(oldest, upto - step);
    -- The text of a picture is looked at only once the newest ones have been put first, so for no more than needed.
    for one in
      select 'screenshot' as kind, s.id, s.taken_at as at, s.pc_id, s.screen_text as said from public.screenshots s
        where s.entity_id = customer and s.screen_text is not null and app.words_in(s.screen_text) @@ each_word
          and app.hour_of(s.taken_at) between app.hour_of(since) and app.hour_of(upto)
          and s.taken_at >= since and s.taken_at < upto
          and case when s.person_id is null then s.area_id = any (places) else s.person_id = any (people) end
      union all
      select 'recording', r.id, r.started_at, null, r.screen_text from public.recordings r
        where r.entity_id = customer and r.screen_text is not null and app.words_in(r.screen_text) @@ each_word
          and r.started_at >= since and r.started_at < upto and r.asked_at > oldest_clip
          and case when r.person_id is null then r.area_id = any (places) else r.person_id = any (people) end
      order by at desc, id
    loop
      if (cardinality(typed) = 1 or strpos(' ' || app.plain_words(one.said), in_order) > 0)
        and (one.pc_id is null or not app.is_private(one.pc_id, customer, one.at))
      then
        hits := hits || jsonb_build_object('kind', one.kind, 'id', one.id, 'at', one.at);
        exit when cardinality(hits) > most;
      end if;
      if clock_timestamp() > stop_at then
        back_to := one.at;
        exit;
      end if;
    end loop;
    if back_to is null and since > oldest and cardinality(hits) <= most and clock_timestamp() > stop_at then
      back_to := since;
    end if;
    upto := since;
    step := step * 2;
  end loop;
  return (
    with shown as (
      select h.place, h.hit ->> 'kind' as kind, (h.hit ->> 'id')::uuid as id, (h.hit ->> 'at')::timestamptz as at
      from unnest(hits) with ordinality h (hit, place)
      where h.place <= most and h.place > (greatest(page, 1)::bigint - 1) * 50 and h.place <= greatest(page, 1)::bigint * 50
    ),
    whole as (
      select h.place, h.kind, h.id, h.at, s.pc_id, s.person_id, s.screen_text, null::text as number, null::int as seconds
        from shown h join public.screenshots s on s.entity_id = customer and s.id = h.id and s.taken_at = h.at where h.kind = 'screenshot'
      union all
      select h.place, h.kind, h.id, h.at, r.pc_id, r.person_id, r.screen_text, r.number, r.seconds
        from shown h join public.recordings r on r.id = h.id where h.kind = 'recording'
    )
    select jsonb_build_object('found', least(cardinality(hits), most), 'more', cardinality(hits) > most, 'back_to', back_to,
      'hits', (select coalesce(jsonb_agg(jsonb_build_object('kind', w.kind, 'id', w.id, 'at', w.at,
          'time_zone', coalesce(app.zone_of(w.person_id, w.pc_id), 'Asia/Kolkata'), 'pc', p.number,
          'person', (select trim(u.first_name || ' ' || u.last_name) from public.users u where u.id = w.person_id),
          'text', substr(w.screen_text, greatest(1, b.begins - 60), 200), 'cut', b.begins > 61,
          'number', w.number, 'seconds', w.seconds) order by w.place), '[]')
        from whole w join public.pcs p on p.id = w.pc_id
        cross join lateral (select regexp_instr(w.screen_text, as_read, 1, 1, 0, 'i') as begins) b)));
end $$;

-- All the text of one screenshot or clip. Nothing for what the caller may not see, as if it didn't exist.
create function public.screen_text_of(kind text, id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
begin
  if not (app.can('monitoring.view') and app.can('screen_text.view')) then
    raise exception 'forbidden';
  end if;
  if kind = 'recording' then
    return (select jsonb_build_object('text', r.screen_text) from public.recordings r
      where r.entity_id = customer and r.id = screen_text_of.id and r.state = 'saved' and r.asked_at > app.kept_from('recording')
        and case when r.person_id is null then r.area_id = any (places) else r.person_id = any (people) end);
  end if;
  return (select jsonb_build_object('text', s.screen_text, 'app', f.seen, 'screen', s.screen_no) from public.screenshots s
    left join lateral (select coalesce(u.site_host, u.app_name) || coalesce(' · ' || u.window_title, '') as seen from public.app_usage u
      where u.entity_id = customer and u.pc_id = s.pc_id and u.started_at <= s.taken_at
        and u.started_at > s.taken_at - interval '1 hour' and u.ended_at > s.taken_at and u.person_id is not distinct from s.person_id
      order by u.started_at desc limit 1) f on true
    where s.entity_id = customer and s.id = screen_text_of.id and s.taken_at > app.kept_from('screenshot')
      and case when s.person_id is null then s.area_id = any (places) else s.person_id = any (people) end
      and not app.is_private(s.pc_id, customer, s.taken_at));
end $$;

----------------------------------------------------------------------------------------------------------- printing

create table public.print_jobs (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  pc_id uuid not null,
  -- The PC's own id for it, the same each time it is sent.
  sent_id uuid not null,
  person_id uuid,
  location_id uuid not null,
  area_id uuid not null,
  printed_at timestamptz not null,
  document text,
  printer text not null,
  pages int not null check (pages > 0),
  copies int not null check (copies > 0),
  is_colour boolean not null,
  app_name text,
  has_images boolean not null,
  created_at timestamptz not null default now(),
  unique (entity_id, id),
  unique (entity_id, pc_id, sent_id),
  foreign key (entity_id, pc_id) references public.pcs (entity_id, id) on delete cascade,
  foreign key (entity_id, person_id) references public.users (entity_id, id),
  foreign key (entity_id, location_id, area_id) references public.areas (entity_id, location_id, id)
);
comment on table public.print_jobs is 'One row for each print job. Nobody deletes one: only its age does, or a minute that turns out to be Private time.';
comment on column public.print_jobs.person_id is 'Empty on a Shared PC, and for a Windows account that isn''t matched yet.';
comment on column public.print_jobs.has_images is 'False when the printer''s driver doesn''t let the program see the pages.';
create index print_jobs_time on public.print_jobs (entity_id, printed_at desc);
create index print_jobs_person on public.print_jobs (entity_id, person_id, printed_at desc);
create index print_jobs_place on public.print_jobs (entity_id, location_id, area_id);

create table public.print_pages (
  entity_id uuid not null references public.entities (id),
  print_job_id uuid not null,
  page_no int not null check (page_no between 1 and 500),
  file_path text not null,
  bytes int not null check (bytes > 0),
  created_at timestamptz not null default now(),
  primary key (entity_id, print_job_id, page_no),
  foreign key (entity_id, print_job_id) references public.print_jobs (entity_id, id) on delete cascade
);
comment on table public.print_pages is 'An image of each printed page. It is kept for less long than the job itself.';

create function app.drop_page_file() returns trigger
language plpgsql set search_path = '' as $$
begin
  insert into app.old_files (path, delete_after) values (old.file_path, now() + interval '10 minutes') on conflict do nothing;
  return null;
end $$;
create trigger drop_file after delete on public.print_pages for each row execute function app.drop_page_file();

alter table public.print_jobs enable row level security;
create policy print_jobs_read on public.print_jobs for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('monitoring.view'))
    and case when person_id is null then area_id = any ((select app.my_scope_area_ids())::uuid[])
      else person_id = any ((select app.my_person_ids())::uuid[]) end);
-- Whether there are page images is told by prints_page, to those who may open them.
grant select (id, entity_id, pc_id, sent_id, person_id, location_id, area_id, printed_at, document, printer, pages, copies,
  is_colour, app_name, created_at) on public.print_jobs to authenticated;

alter table public.print_pages enable row level security;
create policy print_pages_read on public.print_pages for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('screen_text.view'))
    and exists (select from public.print_jobs j where j.entity_id = print_pages.entity_id and j.id = print_pages.print_job_id));
grant select on public.print_pages to authenticated;

create or replace function app.kept_from(kind text) returns timestamptz
language sql stable set search_path = '' as $$
  select now() - case kind when 'screenshot' then interval '3 years' when 'recording' then interval '6 months'
    when 'log' then interval '3 years' when 'page' then interval '1 year' end;
$$;

-- Who and where, for what belongs to the whole PC: printing, and what M14 adds. It is never noted on an employee's own PC
-- (AD-13), nor in Private time.
create function app.log_credit(pc public.pcs, account text, at timestamptz)
returns table (person_id uuid, location_id uuid, area_id uuid)
language sql stable set search_path = '' as $$
  select c.* from app.credit(pc.id, account, at) c
  where at <= now() and at > now() - interval '10 days' and not app.is_private(pc.id, pc.entity_id, at)
    and exists (select from public.pc_assignments w where w.pc_id = pc.id and w.account_id is null and w.ownership = 'company'
      and w.starts_at <= at and coalesce(w.ends_at > at, true));
$$;

create function app.save_prints(pc public.pcs, prints jsonb) returns uuid[]
language plpgsql set search_path = '' as $$
declare
  refused uuid[];
begin
  -- A copied key can't fill the database. A PC keeps them and tries again later.
  if (select count(*) >= 2000 from public.print_jobs j
    where j.entity_id = pc.entity_id and j.pc_id = pc.id and j.created_at > now() - interval '1 hour')
  then
    raise exception 'limit_reached';
  end if;
  with sent as materialized (
    select distinct on (v.id) v.*, c.* from jsonb_array_elements(prints) p
    cross join lateral (select (p ->> 'id')::uuid as id, app.moment(p, 'at') as at,
      nullif(left(trim(p ->> 'document'), 300), '') as document, app.short_text(p, 'printer') as printer, app.short_text(p, 'app') as app_name,
      app.whole_number(p, 'pages') as pages, app.whole_number(p, 'copies') as copies,
      p -> 'colour' = 'true' as is_colour, p -> 'pageImages' = 'true' as has_images) v
    left join lateral app.log_credit(pc, p ->> 'account', v.at) c on v.printer is not null and v.pages is not null and v.copies is not null
    order by v.id
  ),
  saved as (
    insert into public.print_jobs (entity_id, pc_id, sent_id, person_id, location_id, area_id, printed_at, document, printer, pages,
        copies, is_colour, app_name, has_images)
      select pc.entity_id, pc.id, s.id, s.person_id, s.location_id, s.area_id, s.at, s.document, s.printer, s.pages, s.copies,
        coalesce(s.is_colour, false), s.app_name, coalesce(s.has_images, false)
      from sent s where s.location_id is not null
      on conflict do nothing)
  select array_agg(s.id) into refused from sent s where s.location_id is null;
  return coalesce(refused, '{}');
end $$;

-- What was noted before its minute turned out to be Private time goes, and its files with it.
create function app.drop_private_logs(pc public.pcs, private_at timestamptz[]) returns void
language sql volatile set search_path = '' as $$
  delete from public.print_jobs j using unnest(private_at) p (at)
    where j.entity_id = pc.entity_id and j.pc_id = pc.id and j.printed_at >= p.at and j.printed_at < p.at + interval '1 minute';
$$;

-- As before, and with the logs.
create or replace function app.drop_spoiled(pc public.pcs, minutes jsonb) returns void
language plpgsql volatile set search_path = '' as $$
declare
  private_at timestamptz[];
  first_at timestamptz;
  last_at timestamptz;
begin
  with sent as (
    select date_trunc('minute', app.moment(m, 'at')) as at, coalesce(m ->> 'state' = 'private', false) as is_private
    from jsonb_array_elements(minutes) m)
  insert into app.refused_minutes as r (pc_id, minute_at, is_private)
    select pc.id, s.at, bool_or(s.is_private) from sent s
    where s.at <= now() and s.at > now() - interval '10 days' and not exists (
      select from public.activity_minutes a where a.entity_id = pc.entity_id and a.pc_id = pc.id and a.minute_at = s.at)
    group by s.at
    on conflict (pc_id, minute_at) do update set is_private = true where excluded.is_private and not r.is_private;

  select array_agg(t.at) filter (where m ->> 'state' = 'private' and app.is_private(pc.id, pc.entity_id, t.at)),
      min(t.at), max(t.at)
    into private_at, first_at, last_at
  from jsonb_array_elements(minutes) m cross join lateral (select date_trunc('minute', app.moment(m, 'at')) as at) t
  where t.at <= now() and t.at > now() - interval '10 days';

  perform app.drop_private_logs(pc, private_at);
  with shots as (
    delete from public.screenshots s using unnest(private_at) as p (at)
      where s.entity_id = pc.entity_id and s.pc_id = pc.id and s.taken_at >= p.at and s.taken_at < p.at + interval '1 minute'
      returning s.file_path, s.thumb_path),
  clips as (
    select r.id, r.file_path from public.recordings r
      where r.entity_id = pc.entity_id and r.pc_id = pc.id and r.state = 'saved' and r.asked_at > first_at - interval '1 hour'
        and r.started_at < last_at + interval '1 minute' and app.is_spoiled(r, r.started_at, r.seconds)
      for update),
  failed as (
    update public.recordings r set state = 'failed', file_path = null, started_at = null, seconds = null, bytes = null
      from clips c where r.id = c.id)
  insert into app.old_files (path, delete_after)
    select f.path, now() + interval '10 minutes' from (
      select unnest(array[s.file_path, s.thumb_path]) as path from shots s union all select c.file_path from clips c) f
    on conflict do nothing;
end $$;

-- As before, and with the logs: one list for each kind.
drop function public.device_upload_batch(text, uuid, jsonb, jsonb, jsonb, jsonb, jsonb);
create function public.device_upload_batch(
  device_key text, batch_id uuid, events jsonb, minutes jsonb default '[]', apps jsonb default '[]',
  hardware jsonb default null, notices jsonb default '[]', logs jsonb default '{}'
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  pc constant public.pcs := app.pc_of_key(device_key);
  refused uuid[];
  refused_minutes jsonb := '[]';
begin
  if batch_id is null then
    raise exception 'invalid';
  end if;
  perform app.check_list(events, 500, true);
  perform app.check_list(coalesce(minutes, '[]'), 1500, false);
  perform app.check_list(coalesce(apps, '[]'), 1000, true);
  perform app.check_list(coalesce(notices, '[]'), 50, true);
  perform app.check_list(coalesce(nullif(logs -> 'prints', 'null'), '[]'), 500, true);
  -- One batch every 5 minutes is usual. After a week offline about 20 come at once.
  if (app.hit('upload ' || pc.id, 120, interval '1 hour', interval '10 minutes')).wait_seconds > 0 then
    raise exception 'limit_reached';
  end if;

  refused := app.save_events(pc, events);
  if jsonb_typeof(hardware) = 'object' and app.may_record(pc) then
    perform app.save_hardware(pc, hardware);
  end if;
  if jsonb_array_length(coalesce(notices, '[]')) > 0 then
    refused := refused || app.save_notices(pc, notices);
  end if;
  if jsonb_array_length(coalesce(minutes, '[]')) > 0 then
    refused_minutes := app.save_minutes(pc, minutes);
    perform app.drop_spoiled(pc, minutes);
  end if;
  if jsonb_array_length(coalesce(apps, '[]')) > 0 then
    refused := refused || app.save_apps(pc, apps);
  end if;
  -- After the minutes, which say when it was Private time.
  if jsonb_typeof(logs -> 'prints') = 'array' then
    refused := refused || app.save_prints(pc, logs -> 'prints');
  end if;
  return jsonb_build_object('refused', refused, 'refused_minutes', refused_minutes);
end $$;
grant execute on function public.device_upload_batch(text, uuid, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb) to anon;

-- A place for the image of one page. The job itself has to be there already.
create function public.device_page_link(device_key text, media_id uuid, print_id uuid, page_no int, bytes int) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  pc constant public.pcs := app.pc_of_key(device_key);
  job public.print_jobs;
  known app.uploads;
begin
  if (app.hit('files ' || pc.id, 1500, interval '1 hour', interval '10 minutes')).wait_seconds > 0 then
    raise exception 'limit_reached';
  end if;
  select * into job from public.print_jobs j where j.entity_id = pc.entity_id and j.pc_id = pc.id and j.sent_id = print_id;
  if media_id is null or not coalesce(job.has_images and job.printed_at > now() - interval '10 days'
      and page_no between 1 and least(job.pages, 500) and bytes between 1 and 5000000, false) or not app.may_record(pc) then
    raise exception 'invalid';
  end if;
  if exists (select from public.print_pages p where p.entity_id = pc.entity_id and p.print_job_id = job.id and p.page_no = device_page_link.page_no) then
    return '{"done": true}';
  end if;
  insert into app.uploads as u (pc_id, media_id, kind, file_path, row)
    values (pc.id, media_id, 'page', app.new_path(pc.entity_id, pc.id, job.printed_at, 'webp'),
      jsonb_build_object('print_job_id', job.id, 'page_no', page_no, 'bytes', bytes))
    on conflict on constraint uploads_pc_id_media_id_key do update set row = excluded.row where u.done_at is null and u.kind = 'page'
    returning * into known;
  if known.id is null then
    raise exception 'invalid';
  end if;
  return jsonb_build_object('done', false, 'path', known.file_path);
end $$;
grant execute on function public.device_page_link(text, uuid, uuid, int, int) to anon;

-- As before, and with what the PC read on a picture (nothing means that it couldn't read it), and for the image of a page.
drop function public.device_media_done(text, uuid);
create function public.device_media_done(device_key text, media_id uuid, screen_text text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  pc constant public.pcs := app.pc_of_key(device_key);
  said constant text := left(screen_text, 20000);
  known app.uploads;
  shot public.screenshots;
  film public.recordings;
  clip public.recordings;
  page public.print_pages;
begin
  select * into known from app.uploads u where u.pc_id = pc.id and u.media_id = device_media_done.media_id for update;
  if known.id is null then
    return '{"saved": false}';
  elsif known.done_at is not null then
    return '{"saved": true}';
  end if;
  if known.kind = 'recording' then
    film := jsonb_populate_record(null::public.recordings, known.row);
    select * into clip from public.recordings r where r.entity_id = pc.entity_id and r.id = known.media_id for update;
    if app.is_spoiled(clip, film.started_at, film.seconds) then
      raise exception 'invalid';
    end if;
    -- Also one that had been given up as failed.
    update public.recordings r set state = 'saved', pc_offline = false, started_at = film.started_at, seconds = film.seconds,
        screen_no = film.screen_no, file_path = known.file_path, bytes = film.bytes, screen_text = said
      where r.id = clip.id;
  elsif known.kind = 'page' then
    page := jsonb_populate_record(null::public.print_pages, known.row);
    -- The job is gone when it turned out to be from Private time.
    perform from public.print_jobs j where j.entity_id = pc.entity_id and j.id = page.print_job_id for key share;
    if not found then
      raise exception 'invalid';
    end if;
    insert into public.print_pages (entity_id, print_job_id, page_no, file_path, bytes)
      values (pc.entity_id, page.print_job_id, page.page_no, known.file_path, page.bytes) on conflict do nothing;
    if not found then
      insert into app.old_files (path, delete_after) values (known.file_path, now() + interval '10 minutes') on conflict do nothing;
    end if;
  else
    shot := jsonb_populate_record(null::public.screenshots, known.row);
    if app.is_private(pc.id, pc.entity_id, shot.taken_at) then
      raise exception 'invalid';
    end if;
    insert into public.screenshots (id, entity_id, pc_id, person_id, location_id, area_id, taken_at, screen_no, file_path,
        thumb_path, bytes, reason, is_blurred, screen_text)
      values (known.id, pc.entity_id, pc.id, shot.person_id, shot.location_id, shot.area_id, shot.taken_at, shot.screen_no,
        known.file_path, known.thumb_path, shot.bytes, shot.reason, shot.is_blurred, case when not shot.is_blurred then said end);
  end if;
  update app.uploads u set done_at = now() where u.id = known.id;
  return '{"saved": true}';
end $$;
grant execute on function public.device_media_done(text, uuid, text) to anon;

-- The newest 1,000 print jobs of those whom the caller sees, 50 at a time. Whether there are page images is told only to
-- those who may open them.
create function public.prints_page(page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  most constant int := 1000;
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  opens constant boolean := app.can('screen_text.view');
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  end if;
  return (
    with mine as materialized (
      select j.*, row_number() over (order by j.printed_at desc, j.id) as place from (
        select a.* from public.print_jobs a
        where a.entity_id = customer and a.printed_at > app.kept_from('log')
          and case when a.person_id is null then a.area_id = any (places) else a.person_id = any (people) end
        order by a.printed_at desc, a.id limit most + 1) j)
    select jsonb_build_object('found', least((select count(*) from mine), most), 'more', (select count(*) from mine) > most,
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'at', j.printed_at,
          'time_zone', coalesce(app.zone_of(j.person_id, j.pc_id), 'Asia/Kolkata'), 'pc', p.number, 'use', p.pc_use,
          'person', (select trim(u.first_name || ' ' || u.last_name) from public.users u where u.id = j.person_id),
          'document', j.document, 'printer', j.printer, 'pages', j.pages, 'copies', j.copies, 'colour', j.is_colour, 'app', j.app_name,
          'images', case when not opens then null when not j.has_images then 'not_available' when j.printed_at <= app.kept_from('page') then 'deleted'
            when exists (select from public.print_pages g where g.entity_id = customer and g.print_job_id = j.id) then 'here' else 'coming' end)
        order by j.place), '[]')
        from mine j join public.pcs p on p.id = j.pc_id
        where j.place <= most and j.place > (greatest(page, 1)::bigint - 1) * 50 and j.place <= greatest(page, 1)::bigint * 50)));
end $$;

-- Where the images of one job's pages are, for the server, which makes the short links.
create function public.print_pages_of(job uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
begin
  if not (app.can('monitoring.view') and app.can('screen_text.view')) then
    raise exception 'forbidden';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('page', g.page_no, 'path', g.file_path) order by g.page_no), '[]')
    from public.print_jobs j join public.print_pages g on g.entity_id = customer and g.print_job_id = j.id
    where j.entity_id = customer and j.id = job and j.printed_at > app.kept_from('page')
      and case when j.person_id is null then j.area_id = any (places) else j.person_id = any (people) end);
end $$;

grant execute on function public.screen_text_search(text, int), public.screen_text_of(text, uuid), public.prints_page(int),
  public.print_pages_of(uuid) to authenticated;
