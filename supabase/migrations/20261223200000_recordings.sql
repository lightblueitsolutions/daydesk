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
  -- How long it should be, counted from when the PC starts.
  wanted_seconds int not null check (wanted_seconds between 1 and 600),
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
comment on column public.recordings.pc_offline is 'Why it failed, when the PC was offline.';
create index recordings_time on public.recordings (entity_id, asked_at desc);
create index recordings_person on public.recordings (entity_id, person_id);
create index recordings_pc on public.recordings (entity_id, pc_id, asked_at);
create index recordings_by on public.recordings (entity_id, by_user);
create index recordings_place on public.recordings (entity_id, location_id, area_id);
create index recordings_asked on public.recordings (asked_at) where state = 'asked';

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

-- A minute counts as soon as the clip touches it.
create function app.has_private(pc uuid, customer uuid, from_at timestamptz, seconds int) returns boolean
language sql stable set search_path = '' as $$
  select exists (select from public.activity_minutes m where m.entity_id = customer and m.pc_id = pc and m.state = 'private'
    and m.minute_at >= date_trunc('minute', from_at) and m.minute_at < from_at + seconds * interval '1 second');
$$;

----------------------------------------------------------------------------------------------------- asking for a clip

-- Record in live view. A second one while the first still runs makes that clip longer, so one clip covers both.
create function public.record_start(pc uuid, screen_no int default 1, seconds int default 120) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('live.start');
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  on_pc public.pcs;
  who record;
  clip public.recordings;
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  elsif not coalesce(screen_no between 1 and 16 and seconds between 1 and 600, false) then
    raise exception 'invalid';
  end if;
  select * into on_pc from public.pcs p where p.entity_id = me.entity_id and p.id = record_start.pc for no key update;
  -- Who is at the PC now decides who may record it.
  select * into who from app.credit(on_pc.id, (select a.fingerprint from public.pc_accounts a where a.id = on_pc.signed_in_account_id), now());
  if who.location_id is null or not app.may_record(on_pc)
    or not (case when who.person_id is null then who.area_id = any (places) else who.person_id = any (people) end) then
    raise exception 'not_found';
  elsif coalesce(on_pc.last_seen_at < now() - interval '2 minutes', true) then
    raise exception 'offline';
  end if;

  update public.recordings r
    set wanted_seconds = least(600, greatest(r.wanted_seconds, ceil(extract(epoch from now() - r.asked_at))::int + record_start.seconds))
    where r.entity_id = me.entity_id and r.pc_id = on_pc.id and r.state = 'asked' and r.stopped_at is null
      and r.asked_at + r.wanted_seconds * interval '1 second' > now()
    returning * into clip;
  if clip.id is null then
    insert into public.recordings (entity_id, sequence, pc_id, person_id, location_id, area_id, screen_no, wanted_seconds, reason, by_user)
      values (me.entity_id, app.next_number(me.entity_id, 'recording'), on_pc.id, who.person_id, who.location_id, who.area_id,
        record_start.screen_no, record_start.seconds, 'live_view', me.id)
      returning * into clip;
  end if;
  perform app.write_audit(me.entity_id, me.id, 'Recording', 'recording', clip.id, null, null,
    format('Recorded %s from live view (%s)', on_pc.number, clip.number));
  return jsonb_build_object('id', clip.id, 'number', clip.number, 'seconds', clip.wanted_seconds);
end $$;

-- Ends a clip early. What there is so far is saved.
create function public.record_stop(recording uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('live.start');
begin
  update public.recordings r set stopped_at = now()
    where r.entity_id = me.entity_id and r.id = recording and r.by_user = me.id and r.state = 'asked' and r.stopped_at is null;
end $$;

-- What a PC is told at its check-in: the update as before, and the clips to make or to end.
alter function app.commands_for(public.pcs) rename to update_command;
create function app.commands_for(pc public.pcs) returns jsonb
language sql volatile set search_path = '' as $$
  select app.update_command(pc) || (
    select coalesce(jsonb_agg(jsonb_build_object('name', 'record', 'id', r.id, 'screen', r.screen_no, 'seconds', r.wanted_seconds,
        'stop', r.stopped_at is not null) order by r.asked_at), '[]')
    from public.recordings r
    where r.entity_id = pc.entity_id and r.pc_id = pc.id and r.state = 'asked' and app.may_record(pc)
      and case when r.stopped_at is null then r.asked_at + r.wanted_seconds * interval '1 second' > now()
        else r.stopped_at > now() - interval '10 minutes' end);
$$;

------------------------------------------------------------------------------------------------- the clip arrives

alter table app.uploads alter column thumb_path drop not null;

-- A place for the file of a clip that was asked for.
create function public.device_clip_link(
  device_key text, recording uuid, started_at timestamptz, account text, seconds int, screen_no int, bytes int
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  pc constant public.pcs := app.pc_of_key(device_key);
  clip public.recordings;
  who record;
  known app.uploads;
begin
  if (app.hit('files ' || pc.id, 1500, interval '1 hour', interval '10 minutes')).wait_seconds > 0 then
    raise exception 'limit_reached';
  end if;
  select * into clip from public.recordings r where r.entity_id = pc.entity_id and r.pc_id = pc.id and r.id = recording;
  if clip.state = 'saved' then
    return '{"done": true}';
  end if;
  select * into who from app.credit(pc.id, account, device_clip_link.started_at);
  if clip.id is null or who.location_id is null or not app.may_record(pc)
    -- A few seconds more than asked for, because a clip ends with a whole picture.
    or not coalesce(seconds between 1 and 610 and screen_no between 1 and 16 and bytes between 1 and 200000000
      and device_clip_link.started_at between clip.asked_at - interval '1 minute' and clip.asked_at + interval '11 minutes'
      and device_clip_link.started_at <= now() + interval '1 minute' and clip.asked_at > now() - interval '10 days', false)
    or app.has_private(pc.id, pc.entity_id, device_clip_link.started_at, seconds) then
    raise exception 'invalid';
  end if;
  insert into app.uploads as u (pc_id, media_id, kind, file_path, row)
    values (pc.id, clip.id, 'recording', app.new_path(pc.entity_id, pc.id, device_clip_link.started_at, 'mp4'),
      jsonb_build_object('person_id', who.person_id, 'location_id', who.location_id, 'area_id', who.area_id,
        'started_at', device_clip_link.started_at, 'seconds', seconds, 'screen_no', screen_no, 'bytes', bytes))
    on conflict on constraint uploads_pc_id_media_id_key do update set row = excluded.row where u.done_at is null
    returning * into known;
  if known.id is null then
    -- It arrived, and then it had to go: a minute of it was Private time.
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
  clip public.recordings;
begin
  select * into known from app.uploads u where u.pc_id = pc.id and u.media_id = device_media_done.media_id for update;
  if known.id is null then
    return '{"saved": false}';
  elsif known.done_at is not null then
    return '{"saved": true}';
  end if;
  if known.kind = 'recording' then
    clip := jsonb_populate_record(null::public.recordings, known.row);
    if app.has_private(pc.id, pc.entity_id, clip.started_at, clip.seconds) then
      raise exception 'invalid';
    end if;
    -- Also one that had been given up as failed.
    update public.recordings r set state = 'saved', pc_offline = false, person_id = clip.person_id, location_id = clip.location_id,
        area_id = clip.area_id, started_at = clip.started_at, seconds = clip.seconds, screen_no = clip.screen_no,
        file_path = known.file_path, bytes = clip.bytes
      where r.entity_id = pc.entity_id and r.id = known.media_id;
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

-- As before, and a clip that touches a minute of Private time goes too.
create or replace function app.drop_private_shots() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select from added where state = 'private') then
    with shots as (
      delete from public.screenshots s using added m
      where m.state = 'private' and s.entity_id = m.entity_id and s.pc_id = m.pc_id and s.taken_at >= m.minute_at
        and s.taken_at < m.minute_at + interval '1 minute' returning s.file_path, s.thumb_path),
    clips as (
      select r.id, r.file_path from public.recordings r where r.state = 'saved' and exists (select from added m
        where m.state = 'private' and r.entity_id = m.entity_id and r.pc_id = m.pc_id
          and m.minute_at >= date_trunc('minute', r.started_at) and m.minute_at < r.started_at + r.seconds * interval '1 second')
      for update),
    failed as (
      update public.recordings r set state = 'failed', file_path = null from clips c where r.id = c.id)
    insert into app.old_files (path, delete_after)
      select p, now() + interval '10 minutes' from (
        select unnest(array[s.file_path, s.thumb_path]) as p from shots s union all select c.file_path from clips c) f
      on conflict do nothing;
  end if;
  return null;
end $$;

create or replace function app.job_files() returns text
language sql volatile set search_path = '' as $$
  with given_up as (
    delete from app.uploads u where u.done_at is null and u.started_at < now() - interval '1 day' returning u.file_path, u.thumb_path)
  insert into app.old_files (path, delete_after)
    select p, now() + interval '10 minutes' from given_up g cross join lateral unnest(array[g.file_path, g.thumb_path]) p
    where p is not null on conflict do nothing;
  delete from app.uploads u where u.started_at < now() - interval '11 days';
  delete from app.blurs b where b.started_at < now() - interval '1 day';
  select null::text;
$$;

-- Each minute. The PC starts within the length of the clip, or not at all. Then it needs some time to send it. A clip that
-- was made without internet can still arrive later.
create function app.job_recordings() returns text
language sql volatile set search_path = '' as $$
  update public.recordings r set state = 'failed', pc_offline = coalesce(p.last_seen_at < now() - interval '5 minutes', true)
    from public.pcs p where p.entity_id = r.entity_id and p.id = r.pc_id and r.state = 'asked'
      and r.asked_at < now() - interval '10 minutes'
      and r.asked_at + 2 * r.wanted_seconds * interval '1 second' + interval '10 minutes' < now();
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
      select r.* from public.recordings r where r.entity_id = customer and r.asked_at > app.kept_from('recording')
        and case when r.person_id is null then r.area_id = any (places) else r.person_id = any (people) end),
    shown as (
      select m.* from mine m order by m.asked_at desc, m.sequence desc limit 50 offset (greatest(1, least(page, 100000)) - 1) * 50)
    select jsonb_build_object('found', (select count(*) from mine), 'clips', (
      select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'number', s.number, 'at', coalesce(s.started_at, s.asked_at),
          'time_zone', coalesce(app.zone_of(s.person_id, s.pc_id), 'Asia/Kolkata'), 'pc', p.number,
          'person', (select trim(u.first_name || ' ' || u.last_name) from public.users u where u.id = s.person_id),
          'seconds', s.seconds, 'state', s.state, 'pc_offline', s.pc_offline, 'reason', s.reason,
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
