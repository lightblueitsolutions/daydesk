-- M5: recordings. Someone presses Record, the PC hears it at its next check-in, makes one clip without sound and sends it as
-- it sends a screenshot. Rules start clips of their own from M13.

-- With the kinds of M20, which can be merged before or after this.
alter table app.counters drop constraint counters_kind_check;
alter table app.counters add constraint counters_kind_check check (kind in ('pc', 'seat_request', 'project', 'task', 'recording'));

create table public.recordings (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  sequence int not null check (sequence > 0),
  number text not null generated always as ('REC-' || lpad(sequence::text, greatest(3, length(sequence::text)), '0')) stored,
  pc_id uuid not null,
  person_id uuid,
  location_id uuid not null,
  area_id uuid not null,
  screen_no int not null check (screen_no between 1 and 16),
  asked_at timestamptz not null default now(),
  -- When the PC heard of it, or when the clip before it ends. From then on it should be this long.
  told_at timestamptz,
  wanted_seconds int not null check (wanted_seconds between 1 and 600),
  -- The longest that the PC was ever told. Without internet it doesn't hear that less will do.
  told_seconds int,
  stopped_at timestamptz,
  state text not null default 'asked' check (state in ('asked', 'saved', 'failed')),
  pc_offline boolean not null default false,
  reason text not null check (reason in ('rule', 'live_view')),
  by_user uuid,
  started_at timestamptz,
  seconds int check (seconds > 0),
  file_path text,
  bytes int check (bytes > 0),
  created_at timestamptz not null default now(),
  unique (entity_id, sequence),
  check (reason = 'rule' or by_user is not null),
  check ((state = 'saved') = (file_path is not null and started_at is not null and seconds is not null and bytes is not null)),
  foreign key (entity_id, pc_id) references public.pcs (entity_id, id) on delete cascade,
  foreign key (entity_id, person_id) references public.users (entity_id, id),
  foreign key (entity_id, by_user) references public.users (entity_id, id),
  foreign key (entity_id, location_id, area_id) references public.areas (entity_id, location_id, id)
);
comment on table public.recordings is 'One row for each clip that was asked for. It never has sound. Nobody deletes one: only its age does, or Private time.';
comment on column public.recordings.person_id is 'Who was at the PC when it was asked for. The clip shows nobody else.';
comment on column public.recordings.pc_offline is 'Why it failed, when the PC was offline.';
create index recordings_time on public.recordings (entity_id, asked_at desc);
create index recordings_person on public.recordings (entity_id, person_id);
create index recordings_pc on public.recordings (entity_id, pc_id, asked_at);
create index recordings_by on public.recordings (entity_id, by_user);
create index recordings_place on public.recordings (entity_id, location_id, area_id);
create index recordings_asked on public.recordings (entity_id, pc_id) where state = 'asked';

alter table public.recordings enable row level security;
create policy recordings_read on public.recordings for select to authenticated
  using (entity_id = (select app.my_entity_id())
    and (select app.can('monitoring.view')) and (select app.can('recordings.view'))
    and case when person_id is null then area_id = any ((select app.my_scope_area_ids())::uuid[])
      else person_id = any ((select app.my_person_ids())::uuid[]) end);
grant select on public.recordings to authenticated;

create or replace function app.kept_from(kind text) returns timestamptz
language sql stable set search_path = '' as $$
  select now() - case kind when 'screenshot' then interval '3 years' when 'recording' then interval '6 months' end;
$$;

-- Everyone who asked for a clip, with the length each needs. It is as long as the longest, and ends when nobody is left.
create table app.recording_askers (
  recording_id uuid not null references public.recordings (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  wanted_seconds int not null,
  primary key (recording_id, user_id)
);
create index recording_askers_user on app.recording_askers (user_id);

-- Whether that account at that moment is still whom the clip was asked for.
create function app.is_of_clip(clip public.recordings, account text, at timestamptz) returns boolean
language sql stable set search_path = '' as $$
  select exists (select from app.credit(clip.pc_id, account, at) c where c.location_id is not null
    and c.person_id is not distinct from clip.person_id and (c.person_id is not null or c.area_id = clip.area_id));
$$;

-- Minutes that a PC sent and that aren't kept: of someone who isn't monitored, or of a private account. Only that they were,
-- because a picture or a clip of that moment can't be kept either. For as long as one can still arrive.
create table app.refused_minutes (
  pc_id uuid not null references public.pcs (id) on delete cascade,
  minute_at timestamptz not null,
  is_private boolean not null,
  primary key (pc_id, minute_at)
);
create index refused_minutes_old on app.refused_minutes (minute_at);

create or replace function app.is_private(pc uuid, customer uuid, at timestamptz) returns boolean
language sql stable set search_path = '' as $$
  select exists (select from public.activity_minutes m where m.entity_id = customer and m.pc_id = pc
      and m.minute_at = date_trunc('minute', at) and m.state = 'private')
    or exists (select from app.refused_minutes m where m.pc_id = pc and m.minute_at = date_trunc('minute', at) and m.is_private);
$$;

-- A minute of Private time spoils a clip as soon as the clip touches it. Someone else's minute does when the clip covers half
-- of it, or when it covers half of the clip. The PC credits a minute to one person, so less can be a minute in which they changed.
create function app.is_spoiled(clip public.recordings, from_at timestamptz, seconds int) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select from (
      select m.minute_at, m.state = 'private' as is_private, m.person_id is distinct from clip.person_id as is_other
        from public.activity_minutes m where m.entity_id = clip.entity_id and m.pc_id = clip.pc_id
          and m.minute_at >= date_trunc('minute', from_at) and m.minute_at < from_at + seconds * interval '1 second'
      union all
      select m.minute_at, m.is_private, true from app.refused_minutes m where m.pc_id = clip.pc_id
          and m.minute_at >= date_trunc('minute', from_at) and m.minute_at < from_at + seconds * interval '1 second') m
    where m.is_private or (m.is_other and
      extract(epoch from least(m.minute_at + interval '1 minute', from_at + seconds * interval '1 second')
        - greatest(m.minute_at, from_at)) >= least(30, seconds / 2.0)));
$$;

create function app.ends_at(clip public.recordings) returns timestamptz
language sql immutable set search_path = '' as $$
  select coalesce(clip.stopped_at, clip.told_at + clip.wanted_seconds * interval '1 second');
$$;

----------------------------------------------------------------------------------------------------- asking for a clip

-- Record in live view. A second one while the first still runs makes that clip longer, so one clip covers both. When the
-- first is nearly over, the PC might not hear of it in time, so the second gets a clip of its own that follows.
create function public.record_start(pc uuid, screen_no int default 1, seconds int default 120) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('live.start');
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  on_pc public.pcs;
  account text;
  who record;
  clip public.recordings;
  passed int := 0;
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  elsif not coalesce(screen_no between 1 and 16 and seconds between 1 and 600, false) then
    raise exception 'invalid';
  end if;
  select * into on_pc from public.pcs p where p.entity_id = me.entity_id and p.id = record_start.pc for no key update;
  account := (select a.fingerprint from public.pc_accounts a where a.id = on_pc.signed_in_account_id);
  -- Who is at the PC now decides who may record it.
  select * into who from app.credit(on_pc.id, account, now());
  if account is null or who.location_id is null or not app.may_record(on_pc)
    or not (case when who.person_id is null then who.area_id = any (places) else who.person_id = any (people) end) then
    raise exception 'not_found';
  elsif coalesce(on_pc.last_seen_at < now() - interval '2 minutes', true) then
    raise exception 'offline';
  end if;

  select * into clip from public.recordings r where r.entity_id = me.entity_id and r.pc_id = on_pc.id and r.state = 'asked'
    and r.stopped_at is null and case when r.told_at is null then r.asked_at > now() - interval '3 minutes'
      else app.ends_at(r) > now() + interval '70 seconds' end
    order by r.asked_at desc limit 1 for update;
  if clip.id is not null and app.is_of_clip(clip, account, now()) then
    passed := greatest(0, ceil(extract(epoch from now() - clip.told_at))::int);
  else
    -- One of somebody else ends at the PC's next check-in.
    insert into public.recordings (entity_id, sequence, pc_id, person_id, location_id, area_id, screen_no, wanted_seconds,
        reason, by_user)
      values (me.entity_id, app.next_number(me.entity_id, 'recording'), on_pc.id, who.person_id, who.location_id, who.area_id,
        record_start.screen_no, record_start.seconds, 'live_view', me.id)
      returning * into clip;
  end if;
  insert into app.recording_askers as a (recording_id, user_id, wanted_seconds)
    values (clip.id, me.id, least(600, passed + record_start.seconds))
    on conflict (recording_id, user_id) do update set wanted_seconds = greatest(a.wanted_seconds, excluded.wanted_seconds);
  update public.recordings r set wanted_seconds = (select max(a.wanted_seconds) from app.recording_askers a where a.recording_id = r.id)
    where r.id = clip.id returning * into clip;
  perform app.write_audit(me.entity_id, me.id, 'Recording', 'recording', clip.id, null, null,
    format('Recorded %s from live view (%s)', on_pc.number, clip.number));
  return jsonb_build_object('id', clip.id, 'number', clip.number, 'seconds', clip.wanted_seconds);
end $$;

-- The caller needs it no longer. When nobody else does, the clip ends, and what there is so far is saved.
create function public.record_stop(recording uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('live.start');
  clip public.recordings;
  others int;
begin
  select * into clip from public.recordings r where r.entity_id = me.entity_id and r.id = recording and r.state = 'asked'
    and coalesce(app.ends_at(r) > now(), true) for update;
  delete from app.recording_askers a where a.recording_id = clip.id and a.user_id = me.id;
  if not found then
    return;
  end if;
  others := (select max(a.wanted_seconds) from app.recording_askers a where a.recording_id = clip.id);
  update public.recordings r set
      wanted_seconds = case when others is null then r.wanted_seconds
        else greatest(1, others, ceil(extract(epoch from now() - r.told_at))::int) end,
      stopped_at = case when others is null then now() end,
      -- The PC never heard of it, so there is nothing to save.
      state = case when others is null and r.told_at is null then 'failed' else r.state end
    where r.id = clip.id;
  perform app.write_audit(me.entity_id, me.id, 'Recording', 'recording', clip.id, null, null,
    format('Stopped recording %s (%s)', (select p.number from public.pcs p where p.id = clip.pc_id), clip.number));
end $$;

-- What a PC is told at its check-in: the update as before, and the clips to make or to end.
alter function app.commands_for(public.pcs) rename to update_command;

-- Only while the person for whom it was asked is at the PC. When someone else is, or nobody, a running clip ends.
create function app.record_commands(pc public.pcs) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  account constant text := (select a.fingerprint from public.pc_accounts a where a.id = pc.signed_in_account_id);
  allowed boolean;
  last_end timestamptz;
  clip public.recordings;
begin
  if not exists (select from public.recordings r where r.entity_id = pc.entity_id and r.pc_id = pc.id and r.state = 'asked') then
    return '[]';
  end if;
  allowed := app.may_record(pc) and account is not null;
  for clip in
    update public.recordings r set stopped_at = now()
      where r.entity_id = pc.entity_id and r.pc_id = pc.id and r.state = 'asked' and r.stopped_at is null and app.ends_at(r) > now()
        and not (allowed and app.is_of_clip(r, account, now()))
      returning r.*
  loop
    perform app.write_audit(pc.entity_id, null, 'Recording', 'recording', clip.id, null, null,
      format('Stopped recording %s, because the person it was asked for can''t be recorded there now (%s)', pc.number, clip.number));
  end loop;
  -- One clip at a time, so a second one begins when the first ends.
  last_end := (select max(app.ends_at(r)) from public.recordings r
    where r.entity_id = pc.entity_id and r.pc_id = pc.id and r.state = 'asked' and r.stopped_at is null);
  update public.recordings r set told_at = greatest(now(), last_end)
    where r.entity_id = pc.entity_id and r.pc_id = pc.id and r.state = 'asked' and r.told_at is null
      and r.asked_at > now() - interval '3 minutes' and allowed and app.is_of_clip(r, account, now());
  update public.recordings r set told_seconds = greatest(r.told_seconds, r.wanted_seconds)
    where r.entity_id = pc.entity_id and r.pc_id = pc.id and r.state = 'asked' and r.told_at is not null and r.stopped_at is null
      and app.ends_at(r) > now() and coalesce(r.told_seconds < r.wanted_seconds, true);
  return (select coalesce(jsonb_agg(jsonb_build_object('name', 'record', 'id', r.id, 'screen', r.screen_no,
      'seconds', r.wanted_seconds, 'stop', r.stopped_at is not null) order by r.asked_at, r.sequence), '[]')
    from public.recordings r where r.entity_id = pc.entity_id and r.pc_id = pc.id and r.state = 'asked'
      and case when r.stopped_at is null then app.ends_at(r) > now() else r.stopped_at > now() - interval '10 minutes' end);
end $$;

create function app.commands_for(pc public.pcs) returns jsonb
language sql volatile set search_path = '' as $$
  select app.update_command(pc) || app.record_commands(pc);
$$;

------------------------------------------------------------------------------------------------- the clip arrives

alter table app.uploads alter column thumb_path drop not null;
-- A place that is asked for again gets its whole day again, for a picture too.
create function app.renew_upload() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.started_at := now();
  return new;
end $$;
create trigger renew_upload before update of row on app.uploads for each row execute function app.renew_upload();

-- A place for the file of a clip that was asked for.
create function public.device_clip_link(
  device_key text, recording uuid, started_at timestamptz, account text, seconds int, screen_no int, bytes int
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  pc constant public.pcs := app.pc_of_key(device_key);
  clip public.recordings;
  ended_at timestamptz;
  known app.uploads;
begin
  if (app.hit('files ' || pc.id, 1500, interval '1 hour', interval '10 minutes')).wait_seconds > 0 then
    raise exception 'limit_reached';
  end if;
  select * into clip from public.recordings r where r.entity_id = pc.entity_id and r.pc_id = pc.id and r.id = recording;
  if clip.state = 'saved' then
    return '{"done": true}';
  end if;
  ended_at := least(now(), device_clip_link.started_at + seconds * interval '1 second');
  if clip.told_at is null or not app.may_record(pc)
    -- The PC may not have heard that less would do, and it ends with a whole picture.
    or not coalesce(seconds between 1 and clip.told_seconds + 10
      and screen_no between 1 and 16 and bytes between 1 and 200000000
      and device_clip_link.started_at between clip.asked_at - interval '1 minute' and clip.told_at + interval '11 minutes'
      and device_clip_link.started_at <= now() + interval '1 minute' and clip.asked_at > now() - interval '10 days', false)
    or not app.is_of_clip(clip, account, device_clip_link.started_at) or not app.is_of_clip(clip, account, ended_at)
    or app.is_spoiled(clip, device_clip_link.started_at, seconds) then
    raise exception 'invalid';
  end if;
  insert into app.uploads as u (pc_id, media_id, kind, file_path, row)
    values (pc.id, clip.id, 'recording', app.new_path(pc.entity_id, pc.id, device_clip_link.started_at, 'mp4'),
      jsonb_build_object('started_at', device_clip_link.started_at, 'seconds', seconds, 'screen_no', screen_no, 'bytes', bytes))
    on conflict on constraint uploads_pc_id_media_id_key do update set row = excluded.row where u.done_at is null
    returning * into known;
  if known.id is null then
    -- It arrived, and then it had to go.
    raise exception 'invalid';
  end if;
  return jsonb_build_object('done', false, 'path', known.file_path);
end $$;

-- As before, and for a clip too.
create or replace function public.device_media_done(device_key text, media_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  pc constant public.pcs := app.pc_of_key(device_key);
  known app.uploads;
  shot public.screenshots;
  film public.recordings;
  clip public.recordings;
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
        screen_no = film.screen_no, file_path = known.file_path, bytes = film.bytes
      where r.id = clip.id;
  else
    shot := jsonb_populate_record(null::public.screenshots, known.row);
    if app.is_private(pc.id, pc.entity_id, shot.taken_at) then
      raise exception 'invalid';
    end if;
    insert into public.screenshots (id, entity_id, pc_id, person_id, location_id, area_id, taken_at, screen_no, file_path,
        thumb_path, bytes, reason, is_blurred)
      values (known.id, pc.entity_id, pc.id, shot.person_id, shot.location_id, shot.area_id, shot.taken_at, shot.screen_no,
        known.file_path, known.thumb_path, shot.bytes, shot.reason, shot.is_blurred);
  end if;
  update app.uploads u set done_at = now() where u.id = known.id;
  return '{"saved": true}';
end $$;

-- A PC can send a picture or a clip before it sends its minutes. When these show Private time, or that someone else was at the
-- PC, it goes. The minutes that weren't kept are noted first.
drop trigger drop_private_shots on public.activity_minutes;
drop function app.drop_private_shots();
create function app.drop_spoiled(pc public.pcs, minutes jsonb) returns void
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

create or replace function public.device_upload_batch(
  device_key text, batch_id uuid, events jsonb, minutes jsonb default '[]', apps jsonb default '[]',
  hardware jsonb default null, notices jsonb default '[]'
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
  return jsonb_build_object('refused', refused, 'refused_minutes', refused_minutes);
end $$;

create or replace function app.job_files() returns text
language sql volatile set search_path = '' as $$
  with given_up as (
    delete from app.uploads u where u.done_at is null and u.started_at < now() - interval '1 day' returning u.file_path, u.thumb_path)
  insert into app.old_files (path, delete_after)
    select p, now() + interval '10 minutes' from given_up g cross join lateral unnest(array[g.file_path, g.thumb_path]) p
    where p is not null on conflict do nothing;
  delete from app.uploads u where u.started_at < now() - interval '11 days';
  delete from app.refused_minutes m where m.minute_at < now() - interval '11 days';
  delete from app.blurs b where b.started_at < now() - interval '1 day';
  select null::text;
$$;

-- Each minute. A clip that the PC didn't hear of within 3 minutes isn't made. One that should have ended 10 minutes ago isn't
-- coming either. It can still arrive later, when the PC had no internet.
create function app.job_recordings() returns text
language sql volatile set search_path = '' as $$
  update public.recordings r set state = 'failed', pc_offline = coalesce(p.last_seen_at < now() - interval '2 minutes', true)
    from public.pcs p where p.entity_id = r.entity_id and p.id = r.pc_id and r.state = 'asked'
      and case when r.told_at is null then r.asked_at < now() - interval '3 minutes'
        else app.ends_at(r) < now() - interval '10 minutes' end;
  select null::text;
$$;
insert into app.jobs (name) values ('recordings');

----------------------------------------------------------------------------------------------------- looking at them

-- The clips of those whom the caller sees, the newest first.
create function public.recordings_list(page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
begin
  if not (app.can('monitoring.view') and app.can('recordings.view')) then
    raise exception 'forbidden';
  end if;
  return (
    with mine as materialized (
      select r.*, r from public.recordings r where r.entity_id = customer and r.asked_at > app.kept_from('recording')
        and case when r.person_id is null then r.area_id = any (places) else r.person_id = any (people) end),
    shown as (
      select m.* from mine m order by m.asked_at desc, m.sequence desc limit 50 offset (greatest(1, least(page, 100000)) - 1) * 50)
    select jsonb_build_object('found', (select count(*) from mine), 'clips', (
      select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'number', s.number, 'at', coalesce(s.started_at, s.asked_at),
          'time_zone', coalesce(app.zone_of(s.person_id, s.pc_id), 'Asia/Kolkata'), 'pc', p.number,
          'person', (select trim(u.first_name || ' ' || u.last_name) from public.users u where u.id = s.person_id),
          'seconds', s.seconds,
          'state', case when s.state <> 'asked' then s.state when s.told_at is null or s.told_at > now() then 'waiting'
            when app.ends_at(s.r) > now() and (s.r).stopped_at is null then 'running' else 'sending' end,
          'pc_offline', s.pc_offline, 'reason', s.reason,
          'by', (select trim(u.first_name || ' ' || u.last_name) from public.users u where u.id = s.by_user))
        order by s.asked_at desc, s.sequence desc), '[]')
      from shown s join public.pcs p on p.id = s.pc_id)));
end $$;

-- Where the file is, for the server, which makes the short link. Each opening is in the audit trail.
create function public.recording_open(recording uuid) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('recordings.view');
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  clip public.recordings;
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  end if;
  select * into clip from public.recordings r where r.entity_id = me.entity_id and r.id = recording and r.state = 'saved'
    and r.asked_at > app.kept_from('recording')
    and case when r.person_id is null then r.area_id = any (places) else r.person_id = any (people) end;
  if clip.id is null then
    raise exception 'not_found';
  end if;
  perform app.write_audit(me.entity_id, me.id, 'Recording viewed', 'recording', clip.id, null, null, clip.number);
  return clip.file_path;
end $$;

grant execute on function public.device_clip_link(text, uuid, timestamptz, text, int, int, int) to anon;
grant execute on function public.record_start(uuid, int, int), public.record_stop(uuid), public.recordings_list(int),
  public.recording_open(uuid) to authenticated;
