-- M6: live view, screenshots on demand, and waking a PC. The video itself goes from the PC to the browser and never comes here.

-- PC speaker sound in live view, off until the company switches it on.
alter table public.entities add column live_sound boolean not null default false;

--------------------------------------------------------------------------------------------------------- waking a PC

-- The name of the channel on which a PC hears "check in now". Only DayDesk's server and that PC know it, so it isn't in
-- public.pcs, which people read. A new device key gets a new name.
create table app.wake_channels (
  pc_id uuid primary key references public.pcs (id) on delete cascade,
  name text not null unique default encode(extensions.gen_random_bytes(32), 'hex')
);

create function app.end_wake_channel() returns trigger
language plpgsql set search_path = '' as $$
begin
  delete from app.wake_channels w where w.pc_id = new.pc_id;
  return null;
end $$;
create trigger end_wake_channel after insert or update of key_hash, cancelled_at on public.device_keys
  for each row execute function app.end_wake_channel();

create function app.wake_channel(pc uuid) returns text
language plpgsql volatile set search_path = '' as $$
begin
  insert into app.wake_channels (pc_id) values (pc) on conflict do nothing;
  return (select w.name from app.wake_channels w where w.pc_id = pc);
end $$;


-------------------------------------------------------------------------------------------------------- the sessions

create table public.live_view_sessions (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  pc_id uuid not null,
  person_id uuid,
  location_id uuid not null,
  area_id uuid not null,
  viewer_id uuid not null,
  kind text not null check (kind in ('video', 'wall')),
  sound boolean not null default false,
  started_at timestamptz not null default now(),
  ends_at timestamptz not null default now() + interval '5 minutes',
  ended_at timestamptz,
  end_reason text check (end_reason in ('viewer', 'replaced', 'time', 'gone', 'person', 'private', 'locked', 'notice', 'off', 'offline')),
  created_at timestamptz not null default now(),
  check ((ended_at is null) = (end_reason is null)),
  foreign key (entity_id, pc_id) references public.pcs (entity_id, id) on delete cascade,
  foreign key (entity_id, person_id) references public.users (entity_id, id),
  foreign key (entity_id, viewer_id) references public.users (entity_id, id),
  foreign key (entity_id, location_id, area_id) references public.areas (entity_id, location_id, id)
);
comment on table public.live_view_sessions is 'Who watched which PC, when and for how long. Nothing of what they saw.';
comment on column public.live_view_sessions.person_id is 'Who was at the PC when it started. The view shows nobody else.';
create index live_view_sessions_time on public.live_view_sessions (entity_id, started_at desc);
create index live_view_sessions_pc on public.live_view_sessions (entity_id, pc_id);
create index live_view_sessions_person on public.live_view_sessions (entity_id, person_id);
create index live_view_sessions_viewer on public.live_view_sessions (entity_id, viewer_id);
create index live_view_sessions_place on public.live_view_sessions (entity_id, location_id, area_id);
create index live_view_sessions_open on public.live_view_sessions (entity_id, pc_id) where ended_at is null;

alter table public.live_view_sessions enable row level security;
create policy live_view_sessions_read on public.live_view_sessions for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('audit.view')));
grant select on public.live_view_sessions to authenticated;

-- For DayDesk's server only: of PCs, named by their own ids or by those of live views and recordings. A PC that hasn't checked in yet has none.
create function public.wake_channels(ids uuid[]) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(w.name), '{}') from app.wake_channels w
    where w.pc_id = any (ids) or w.pc_id in (select s.pc_id from public.live_view_sessions s where s.id = any (ids)
      union all select r.pc_id from public.recordings r where r.id = any (ids));
$$;
grant execute on function public.wake_channels(uuid[]) to service_role;

-- What the browser and the PC need to find each other. It goes when the session ends.
create table app.live_links (
  session_id uuid primary key references public.live_view_sessions (id) on delete cascade,
  -- When the viewer's page last asked. One that was closed asks no more.
  seen_at timestamptz not null default now(),
  -- Otherwise fresh screenshots.
  is_video boolean not null,
  -- 0 is every screen.
  screen_no int not null default 1 check (screen_no between 0 and 16),
  offer_no int not null default 0,
  offer text,
  answer_no int not null default 0,
  answer text,
  -- The PC can't make video.
  no_video boolean not null default false
);

-- Each new picture takes the place of the one before it.
create table app.live_pictures (
  session_id uuid not null references app.live_links (session_id) on delete cascade,
  screen_no int not null check (screen_no between 1 and 16),
  file_path text not null,
  taken_at timestamptz,
  primary key (session_id, screen_no)
);

-- Screenshots that someone asked for from live view. The PC gives the picture the same id.
create table app.asked_shots (
  id uuid primary key default gen_random_uuid(),
  pc_id uuid not null references public.pcs (id) on delete cascade,
  session_id uuid not null references public.live_view_sessions (id) on delete cascade,
  person_id uuid,
  area_id uuid not null,
  screen_no int not null,
  asked_at timestamptz not null default now(),
  done_at timestamptz
);
create index asked_shots_pc on app.asked_shots (pc_id, asked_at);
create index asked_shots_session on app.asked_shots (session_id);

create function app.asked_shot_done() returns trigger
language plpgsql set search_path = '' as $$
begin
  update app.asked_shots a set done_at = now() where a.id = new.media_id and a.pc_id = new.pc_id;
  return null;
end $$;
create trigger asked_shot_done after update of done_at on app.uploads for each row when (new.row ->> 'reason' = 'on_demand')
  execute function app.asked_shot_done();

-- Whether that account at that moment is still whom something was asked for.
create function app.is_still_there(pc uuid, account text, at timestamptz, person uuid, area uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select from app.credit(pc, account, at) c where c.location_id is not null
    and c.person_id is not distinct from person and (c.person_id is not null or c.area_id = area));
$$;

create function app.account_in(pc public.pcs) returns text
language sql stable set search_path = '' as $$
  select a.fingerprint from public.pc_accounts a where a.id = pc.signed_in_account_id;
$$;

create function app.is_open(live public.live_view_sessions, link app.live_links) returns boolean
language sql stable set search_path = '' as $$
  select live.ended_at is null and live.ends_at > now() and link.seen_at > now() - interval '30 seconds';
$$;

-- Of that person's asking alone. The clip goes on for as long as someone else needs it.
create function app.stop_asking(clip_id uuid, asker uuid) returns void
language plpgsql volatile set search_path = '' as $$
declare
  clip public.recordings;
  others int;
begin
  select * into clip from public.recordings r where r.id = clip_id and r.state = 'asked' and coalesce(app.ends_at(r) > now(), true)
    for update;
  delete from app.recording_askers a where a.recording_id = clip.id and a.user_id = asker;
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
  perform app.write_audit(clip.entity_id, asker, 'Recording', 'recording', clip.id, null, null,
    format('Stopped recording %s (%s)', (select p.number from public.pcs p where p.id = clip.pc_id), clip.number));
end $$;

create or replace function public.record_stop(recording uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('live.start');
begin
  perform app.stop_asking(r.id, me.id) from public.recordings r where r.entity_id = me.entity_id and r.id = recording;
end $$;

-- Ends a view once, with everything that belonged to it. A clip that its viewer still records ends too.
create function app.end_live(session uuid, why text) returns void
language plpgsql volatile set search_path = '' as $$
declare
  live public.live_view_sessions;
  link app.live_links;
begin
  select * into live from public.live_view_sessions s where s.id = session and s.ended_at is null for update;
  if not found then
    return;
  end if;
  select * into link from app.live_links l where l.session_id = live.id;
  update public.live_view_sessions s set end_reason = why, ended_at = greatest(s.started_at,
      case why when 'time' then s.ends_at when 'gone' then least(s.ends_at, link.seen_at) else now() end)
    where s.id = live.id returning * into live;
  -- The PC's links to these places work for 5 minutes more.
  insert into app.old_files (path, delete_after)
    select p.file_path, now() + interval '10 minutes' from app.live_pictures p where p.session_id = live.id on conflict do nothing;
  delete from app.live_links l where l.session_id = live.id;
  perform app.write_audit(live.entity_id, live.viewer_id, 'Live view', 'pc', live.pc_id, null, null,
    format('Stopped watching %s after %s', (select p.number from public.pcs p where p.id = live.pc_id),
      (select to_char(floor(t / 60), 'FM99900') || to_char(t % 60, '":"FM00') from floor(extract(epoch from live.ended_at - live.started_at)) t)));
  -- A viewer has one view at a time.
  perform app.stop_asking(a.recording_id, live.viewer_id) from app.recording_askers a
    join public.recordings r on r.id = a.recording_id
    where a.user_id = live.viewer_id and r.entity_id = live.entity_id and r.pc_id = live.pc_id and r.state = 'asked';
end $$;

-- Whether someone who sees these people and these places may watch it.
create function app.may_watch(live public.live_view_sessions, people uuid[], places uuid[]) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(case when live.person_id is null then live.area_id = any (places) else live.person_id = any (people) end, false);
$$;

------------------------------------------------------------------------------------------------------ for the viewer

create function app.screens_of(pc public.pcs) returns int
language sql stable set search_path = '' as $$
  select greatest(1, least(16, coalesce((select jsonb_array_length(h.displays) from public.pc_hardware h
    where h.entity_id = pc.entity_id and h.pc_id = pc.id and jsonb_typeof(h.displays) = 'array'
    order by h.seen_from desc limit 1), 1)));
$$;

-- One PC as video, or up to 4 as fresh screenshots, in the place of what the caller watched until now. Of those 4 it leaves
-- out the ones that can't be watched at this moment, and people whose screenshots are off.
create function public.live_start(pcs uuid[], wall boolean default false) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('live.start');
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  company constant public.entities := (select e from public.entities e where e.id = me.entity_id);
  watched public.pcs;
  who record;
  live public.live_view_sessions;
  problem text;
  started jsonb := '[]';
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  elsif not coalesce(cardinality(pcs) between 1 and case when wall then 4 else 1 end, false) then
    raise exception 'invalid';
  end if;
  -- One start at a time for each customer, so the 26th can't slip in beside the 25th.
  perform pg_advisory_xact_lock(hashtextextended('live ' || me.entity_id, 0));
  for live in select s.* from public.live_view_sessions s
    where s.entity_id = me.entity_id and s.viewer_id = me.id and s.ended_at is null order by s.id
  loop
    perform app.end_live(live.id, 'replaced');
  end loop;
  if not wall then
    if (select count(*) >= 25 from public.live_view_sessions s join app.live_links l on l.session_id = s.id
      where s.entity_id = me.entity_id and s.kind = 'video' and app.is_open(s, l)) then
      raise exception 'limit_reached';
    end if;
  end if;
  for watched in
    select p.* from unnest(pcs) with ordinality as asked (id, place)
      join public.pcs p on p.entity_id = me.entity_id and p.id = asked.id order by asked.place
  loop
    -- Who is at the PC now decides who may watch it.
    select * into who from app.credit(watched.id, app.account_in(watched), now());
    problem := case
      when app.account_in(watched) is null or who.location_id is null or not app.may_record(watched)
        or not (case when who.person_id is null then who.area_id = any (places) else who.person_id = any (people) end) then 'not_found'
      when coalesce(watched.last_seen_at < now() - interval '2 minutes', true) then 'offline'
      when wall and (app.capture_for(watched, who.person_id)).shots_off then 'off' end;
    if problem is not null then
      continue when wall;
      raise exception '%', problem;
    end if;
    insert into public.live_view_sessions (entity_id, pc_id, person_id, location_id, area_id, viewer_id, kind, sound)
      values (me.entity_id, watched.id, who.person_id, who.location_id, who.area_id, me.id,
        case when wall then 'wall' else 'video' end,
        -- On an employee's own PC the sound could be of a private account.
        not wall and company.live_sound and watched.ownership = 'company')
      returning * into live;
    insert into app.live_links (session_id, is_video) values (live.id, not wall);
    perform app.write_audit(me.entity_id, me.id, 'Live view', 'pc', watched.id, null, null,
      format('%s %s', case when wall then 'Watching screenshots of' else 'Started watching' end, watched.number));
    started := started || jsonb_build_object('id', live.id, 'pcId', watched.id, 'sound', live.sound, 'screens', app.screens_of(watched));
  end loop;
  if started = '[]' then
    raise exception '%', case when wall then 'offline' else 'not_found' end;
  end if;
  return started;
end $$;

-- The caller's own view, while it runs.
create function app.my_live(session uuid) returns public.live_view_sessions
language plpgsql volatile set search_path = '' as $$
declare
  me constant public.users := app.need_right('live.start');
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  live public.live_view_sessions;
begin
  select s.* into live from public.live_view_sessions s join app.live_links l on l.session_id = s.id
    where s.entity_id = me.entity_id and s.id = session and s.viewer_id = me.id and app.is_open(s, l) for update of s;
  if live.id is null or not app.can('monitoring.view') or not app.may_watch(live, people, places) then
    raise exception 'expired';
  end if;
  return live;
end $$;

-- What the browser sends for the PC to answer. Again when the relay's password is renewed.
create function public.live_offer(session uuid, offer text) returns int
language plpgsql volatile security definer set search_path = '' as $$
declare
  live constant public.live_view_sessions := app.my_live(session);
  number int;
begin
  if live.kind <> 'video' or not coalesce(offer like 'v=0%' and char_length(offer) <= 20000, false) then
    raise exception 'invalid';
  end if;
  update app.live_links l set offer = live_offer.offer, offer_no = l.offer_no + 1, answer = null, is_video = true, no_video = false,
      screen_no = greatest(1, l.screen_no)
    where l.session_id = live.id returning l.offer_no into number;
  return number;
end $$;

-- Another screen, all of them, or screenshots because the video can't connect.
create function public.live_show(session uuid, screen_no int, video boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  live constant public.live_view_sessions := app.my_live(session);
begin
  if live.kind <> 'video' or not coalesce(live_show.screen_no between case when video then 1 else 0 end and 16, false) then
    raise exception 'invalid';
  elsif not video and (app.capture_for((select p from public.pcs p where p.id = live.pc_id), live.person_id)).shots_off then
    raise exception 'invalid' using detail = 'off';
  end if;
  update app.live_links l set screen_no = live_show.screen_no, is_video = video where l.session_id = live.id;
end $$;

-- "Keep watching": 5 minutes from now.
create function public.live_extend(sessions uuid[]) returns timestamptz
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('live.start');
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  until_at timestamptz;
begin
  update public.live_view_sessions s set ends_at = now() + interval '5 minutes' from app.live_links l
    where l.session_id = s.id and s.entity_id = me.entity_id and s.viewer_id = me.id and s.id = any (sessions) and app.is_open(s, l)
      and app.may_watch(s, people, places)
    returning s.ends_at into until_at;
  if until_at is null then
    raise exception 'expired';
  end if;
  return until_at;
end $$;

-- What the viewer's page asks every few seconds, which also says that it is still open.
create function public.live_look(sessions uuid[]) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('live.start');
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  live public.live_view_sessions;
  link app.live_links;
  watched public.pcs;
  why text;
  answers jsonb := '[]';
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  end if;
  for live in select s.* from public.live_view_sessions s
    where s.entity_id = me.entity_id and s.viewer_id = me.id and s.id = any (sessions) order by s.id for update
  loop
    if live.ended_at is null then
      select * into watched from public.pcs p where p.id = live.pc_id;
      select * into link from app.live_links l where l.session_id = live.id;
      why := case when live.ends_at <= now() then 'time'
        when link.seen_at <= now() - interval '30 seconds' then 'gone'
        when coalesce(watched.last_seen_at < now() - interval '2 minutes', true) then 'offline'
        when not app.may_watch(live, people, places) or not app.may_record(watched) or app.account_in(watched) is null
          or not app.is_still_there(watched.id, app.account_in(watched), now(), live.person_id, live.area_id) then 'person'
        when not link.is_video and (app.capture_for(watched, live.person_id)).shots_off then 'off' end;
      if why is not null then
        perform app.end_live(live.id, why);
        live.end_reason := why;
      end if;
    end if;
    if live.end_reason is not null then
      answers := answers || jsonb_build_object('id', live.id, 'ended', live.end_reason);
      continue;
    end if;
    update app.live_links l set seen_at = now() where l.session_id = live.id;
    answers := answers || jsonb_build_object('id', live.id, 'secondsLeft', ceil(extract(epoch from live.ends_at - now())),
      'video', link.is_video, 'screen', link.screen_no, 'answerNo', link.answer_no, 'answer', link.answer, 'noVideo', link.no_video,
      'pictures', (select coalesce(jsonb_agg(jsonb_build_object('screen', p.screen_no, 'path', p.file_path, 'at', p.taken_at)
          order by p.screen_no), '[]') from app.live_pictures p where p.session_id = live.id and p.taken_at is not null
        and case when link.screen_no = 0 then true else p.screen_no = link.screen_no end),
      'recording', (select r.id from public.recordings r join app.recording_askers a on a.recording_id = r.id and a.user_id = me.id
        where r.entity_id = me.entity_id and r.pc_id = live.pc_id and r.state = 'asked' and r.stopped_at is null
          and coalesce(app.ends_at(r) > now(), r.asked_at > now() - interval '3 minutes') order by r.asked_at desc limit 1),
      'shotsWaiting', (select count(*) from app.asked_shots a where a.session_id = live.id and a.done_at is null
        and a.asked_at > now() - interval '3 minutes'),
      'shotsLost', (select count(*) from app.asked_shots a where a.session_id = live.id and a.done_at is null
        and a.asked_at <= now() - interval '3 minutes'));
  end loop;
  return answers;
end $$;

-- Answers which of the caller's views ended now, and where their pictures are.
create function public.live_end(sessions uuid[]) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('live.start');
  mine uuid[];
  files text[];
begin
  mine := array(select s.id from public.live_view_sessions s
    where s.entity_id = me.entity_id and s.viewer_id = me.id and s.id = any (sessions) and s.ended_at is null order by s.id);
  files := array(select p.file_path from app.live_pictures p where p.session_id = any (mine));
  perform app.end_live(m, 'viewer') from unnest(mine) m;
  return jsonb_build_object('ended', to_jsonb(mine), 'files', to_jsonb(files));
end $$;

-- One screenshot of the screen that the caller watches, or one of each.
create function public.capture_now(session uuid) returns int
language plpgsql volatile security definer set search_path = '' as $$
declare
  live constant public.live_view_sessions := app.my_live(session);
  watched constant public.pcs := (select p from public.pcs p where p.id = live.pc_id);
  screen constant int := (select l.screen_no from app.live_links l where l.session_id = live.id);
  asked int;
begin
  if (app.capture_for(watched, live.person_id)).shots_off then
    raise exception 'invalid' using detail = 'off';
  elsif (select count(*) >= 16 from app.asked_shots a where a.pc_id = watched.id and a.done_at is null
    and a.asked_at > now() - interval '3 minutes') then
    raise exception 'limit_reached';
  end if;
  insert into app.asked_shots (pc_id, session_id, person_id, area_id, screen_no)
    select watched.id, live.id, live.person_id, live.area_id, n
    from generate_series(greatest(1, screen), case when screen = 0 then app.screens_of(watched) else screen end) n;
  get diagnostics asked = row_count;
  perform app.write_audit(live.entity_id, live.viewer_id, 'Live view', 'pc', watched.id, null, null,
    format('On-demand screenshot of %s', watched.number));
  return asked;
end $$;

-- The wall: the PCs that the caller sees, those that are on first, each with its last screenshot for those who have the right
-- to screenshots.
create function public.live_wall(place uuid default null, page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('live.start');
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  my_pcs constant uuid[] := app.my_pc_ids();
  may_shots constant boolean := app.can('screenshots.view');
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  end if;
  return (
    with mine as materialized (
      select p.id, p.location_id, p.sequence, coalesce(p.last_seen_at > now() - interval '2 minutes', false) as is_on
      from public.pcs p where p.entity_id = me.entity_id and p.id = any (my_pcs) and p.seat_state = 'ok'),
    found as (select m.* from mine m where place is null or m.location_id = place),
    shown as (
      select f.*, p as pc, c.person_id as person_now, c.location_id is not null and p.signed_in_account_id is not null
          and case when c.person_id is null then c.area_id = any (places) else c.person_id = any (people) end as may_watch
      from (select * from found f order by f.is_on desc, f.sequence limit 48 offset (greatest(1, least(page, 100000)) - 1) * 48) f
      join public.pcs p on p.id = f.id
      left join lateral app.credit(p.id, app.account_in(p), now()) c on true)
    select jsonb_build_object(
      'open', (select count(*) from public.live_view_sessions s join app.live_links l on l.session_id = s.id
        where s.entity_id = me.entity_id and s.kind = 'video' and app.is_open(s, l)),
      'places', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name) order by lower(l.name)), '[]')
        from public.locations l where l.entity_id = me.entity_id and l.id in (select m.location_id from mine m)),
      'mayOpenShots', may_shots,
      'all', (select count(*) from mine), 'found', (select count(*) from found),
      'pcs', (select coalesce(jsonb_agg(app.pc_card(s.pc, people) || jsonb_build_object(
          'screens', app.screens_of(s.pc),
          'who', (select trim(u.first_name || ' ' || coalesce(u.last_name, '')) from public.users u
            where u.id = coalesce((s.pc).person_id, s.person_now) and u.id = any (people)),
          'mayWatch', coalesce(s.may_watch, false),
          'shotsOff', (app.capture_for(s.pc, s.person_now)).shots_off,
          'shot', (select jsonb_build_object('at', c.taken_at, 'thumb_path', c.thumb_path, 'blurred', c.is_blurred,
              'app', (select jsonb_build_object('name', coalesce(u.site_host, u.app_name), 'title', u.window_title)
                from public.app_usage u where u.entity_id = c.entity_id and u.pc_id = c.pc_id and u.started_at <= c.taken_at
                  and u.started_at > c.taken_at - interval '1 hour' and u.ended_at > c.taken_at
                  and u.person_id is not distinct from c.person_id order by u.started_at desc limit 1))
            from public.screenshots c where may_shots and c.entity_id = me.entity_id and c.pc_id = s.id
              and c.taken_at > app.kept_from('screenshot') and not app.is_private(c.pc_id, c.entity_id, c.taken_at)
              and case when c.person_id is null then c.area_id = any (places) else c.person_id = any (people) end
            order by c.taken_at desc, c.screen_no limit 1)) order by s.is_on desc, s.sequence), '[]')
        from shown s)));
end $$;

grant execute on function public.live_wall(uuid, int), public.live_start(uuid[], boolean), public.live_offer(uuid, text),
  public.live_show(uuid, int, boolean), public.live_extend(uuid[]), public.live_look(uuid[]), public.live_end(uuid[]),
  public.capture_now(uuid) to authenticated;

---------------------------------------------------------------------------------------------------------- for the PC

-- A live view goes on for as long as it is in the list. One that is missing has ended.
create function app.live_commands(pc public.pcs) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  account constant text := app.account_in(pc);
  live public.live_view_sessions;
begin
  for live in select s.* from public.live_view_sessions s where s.entity_id = pc.entity_id and s.pc_id = pc.id and s.ended_at is null
    order by s.id
  loop
    if not app.may_record(pc) or account is null or not app.is_still_there(pc.id, account, now(), live.person_id, live.area_id) then
      perform app.end_live(live.id, 'person');
    end if;
  end loop;
  return (select coalesce(jsonb_agg(jsonb_build_object('name', 'live_start', 'id', s.id, 'video', l.is_video, 'screen', l.screen_no,
        'seconds', ceil(extract(epoch from s.ends_at - now())))
      || case when l.is_video then jsonb_build_object('sound', s.sound, 'offerNo', l.offer_no) else '{}' end
      || case when l.is_video and l.answer_no < l.offer_no then jsonb_build_object('offer', l.offer) else '{}' end
      order by s.started_at, s.id), '[]')
    from public.live_view_sessions s join app.live_links l on l.session_id = s.id
    where s.entity_id = pc.entity_id and s.pc_id = pc.id and app.is_open(s, l) and (l.offer_no > 0 or not l.is_video))
    || (select coalesce(jsonb_agg(jsonb_build_object('name', 'capture_now', 'id', a.id, 'screen', a.screen_no)
      order by a.asked_at, a.screen_no), '[]')
    from app.asked_shots a where a.pc_id = pc.id and a.done_at is null and a.asked_at > now() - interval '3 minutes'
      and app.may_record(pc) and account is not null and app.is_still_there(pc.id, account, now(), a.person_id, a.area_id));
end $$;

create or replace function app.commands_for(pc public.pcs) returns jsonb
language plpgsql volatile set search_path = '' as $$
declare
  -- First, because it locks a live view before its recording, as everything else does.
  live constant jsonb := app.live_commands(pc);
begin
  return app.update_command(pc) || app.record_commands(pc) || live;
end $$;

-- As before, and with the name of the PC's channel.
create or replace function public.device_check_in(
  device_key text, settings_version int, program_version text, pc_clock timestamptz, account jsonb default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  pc public.pcs := app.pc_of_key(device_key);
  account_now uuid;
  settings_now jsonb;
  commands jsonb;
begin
  if pc_clock is null or coalesce(char_length(trim(program_version)), 0) not between 1 and 40 then
    raise exception 'invalid';
  end if;
  account_now := app.account_in_use(pc, case when app.may_record(pc) then account end);
  settings_now := app.pc_settings(pc);
  update public.pcs p set
    last_seen_at = now(),
    program_version = trim(device_check_in.program_version),
    -- A clock can be thousands of years wrong. Ten years either way says enough.
    clock_offset_seconds = greatest(-315360000, least(315360000, extract(epoch from pc_clock - clock_timestamp())))::int,
    signed_in_account_id = account_now,
    settings = settings_now,
    settings_version = p.settings_version + (settings_now is distinct from p.settings)::int
    where p.id = pc.id
    returning * into pc;
  -- Once an hour is enough to tell which keys are in use.
  update public.device_keys k set last_used_at = now()
    where k.pc_id = pc.id and k.cancelled_at is null and coalesce(k.last_used_at < now() - interval '1 hour', true);
  commands := app.commands_for(pc);
  return jsonb_build_object(
    'server_time', clock_timestamp(),
    'wake_channel', app.wake_channel(pc.id),
    'settings', case when device_check_in.settings_version is distinct from pc.settings_version then
      jsonb_build_object('version', pc.settings_version) || settings_now end)
    || case when commands = '[]' then '{}' else jsonb_build_object('commands', commands) end;
end $$;

-- The view that a PC speaks of, while it runs and the same person is there. Otherwise it ends.
create function app.live_of_pc(pc public.pcs, session uuid, account text) returns public.live_view_sessions
language plpgsql volatile set search_path = '' as $$
declare
  live public.live_view_sessions;
begin
  select s.* into live from public.live_view_sessions s join app.live_links l on l.session_id = s.id
    where s.entity_id = pc.entity_id and s.pc_id = pc.id and s.id = session and app.is_open(s, l) for update of s;
  if live.id is not null and not (app.may_record(pc) and account is not null
    and app.is_still_there(pc.id, account, now(), live.person_id, live.area_id)) then
    perform app.end_live(live.id, 'person');
    return null;
  end if;
  return live;
end $$;

-- The PC's half of the connection, or why there is none. `go_on` false: the view has ended.
create function public.device_live_answer(
  device_key text, session uuid, account text, offer_no int default null, answer text default null, refused text default null
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  pc constant public.pcs := app.pc_of_key(device_key);
  live public.live_view_sessions;
begin
  if (app.hit('live ' || pc.id, 20000, interval '1 hour', interval '10 minutes')).wait_seconds > 0 then
    raise exception 'limit_reached';
  elsif refused is not null and refused not in ('person', 'private', 'locked', 'notice', 'no_video')
    or refused is null and not coalesce(answer like 'v=0%' and char_length(answer) <= 20000 and offer_no > 0, false) then
    raise exception 'invalid';
  end if;
  live := app.live_of_pc(pc, session, account);
  if live.id is null then
    return '{"go_on": false}';
  elsif refused <> 'no_video' then
    perform app.end_live(live.id, refused);
    return '{"go_on": false}';
  elsif refused is not null then
    update app.live_links l set no_video = true where l.session_id = live.id;
  else
    -- An answer to an offer that was replaced in the meantime is of no use.
    update app.live_links l set answer = device_live_answer.answer, answer_no = l.offer_no
      where l.session_id = live.id and l.offer_no = device_live_answer.offer_no;
  end if;
  return '{"go_on": true}';
end $$;

-- Says which pictures have arrived, and asks where to put the next ones.
create function public.device_live_pictures(
  device_key text, session uuid, account text, sent jsonb default '[]', pictures jsonb default '[]'
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  pc constant public.pcs := app.pc_of_key(device_key);
  live public.live_view_sessions;
  link app.live_links;
begin
  if (app.hit('live ' || pc.id, 20000, interval '1 hour', interval '10 minutes')).wait_seconds > 0 then
    raise exception 'limit_reached';
  end if;
  perform app.check_list(coalesce(sent, '[]'), 16, false);
  perform app.check_list(coalesce(pictures, '[]'), 16, false);
  if exists (select from jsonb_array_elements(coalesce(pictures, '[]')) p
    where not coalesce(app.whole_number(p, 'screen') between 1 and 16 and app.whole_number(p, 'bytes') between 1 and 2000000, false)) then
    raise exception 'invalid';
  end if;
  live := app.live_of_pc(pc, session, account);
  if live.id is null then
    return '{"go_on": false}';
  elsif app.is_private(pc.id, pc.entity_id, now()) then
    perform app.end_live(live.id, 'private');
    return '{"go_on": false}';
  end if;
  select * into link from app.live_links l where l.session_id = live.id;
  if not link.is_video and (app.capture_for(pc, live.person_id)).shots_off then
    perform app.end_live(live.id, 'off');
    return '{"go_on": false}';
  end if;
  update app.live_pictures p set taken_at = greatest(p.taken_at, least(now(), app.moment(s, 'at')))
    from jsonb_array_elements(coalesce(sent, '[]')) s
    where p.session_id = live.id and p.screen_no = app.whole_number(s, 'screen');
  insert into app.live_pictures (session_id, screen_no, file_path)
    select distinct live.id, app.whole_number(p, 'screen'), app.new_path(pc.entity_id, pc.id, now(), 'webp')
    from (select distinct on (app.whole_number(p, 'screen')) p from jsonb_array_elements(coalesce(pictures, '[]')) p) d (p)
    where not link.is_video and (link.screen_no = 0 or link.screen_no = app.whole_number(p, 'screen'))
    on conflict do nothing;
  return jsonb_build_object('go_on', true, 'places', (
    select coalesce(jsonb_agg(jsonb_build_object('screen', l.screen_no, 'path', l.file_path, 'bytes', app.whole_number(p, 'bytes'))
      order by l.screen_no), '[]')
    from jsonb_array_elements(coalesce(pictures, '[]')) p
    join app.live_pictures l on l.session_id = live.id and l.screen_no = app.whole_number(p, 'screen')
    where not link.is_video and (link.screen_no = 0 or link.screen_no = l.screen_no)));
end $$;

grant execute on function public.device_live_answer(text, uuid, text, int, text, text),
  public.device_live_pictures(text, uuid, text, jsonb, jsonb) to anon;

-- As before, and a screenshot on demand has to be one that someone asked for.
create or replace function public.device_upload_link(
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
  -- Someone asked for exactly this one, of whoever is on it.
  if reason = 'on_demand' and not exists (select from app.asked_shots a where a.id = device_upload_link.media_id and a.pc_id = pc.id
      and a.screen_no = device_upload_link.screen_no and a.person_id is not distinct from who.person_id
      and taken_at between a.asked_at - interval '1 minute' and a.asked_at + interval '5 minutes') then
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

-- Each minute: views whose time is over, or whose page was closed without a word.
create function app.job_live() returns text
language plpgsql volatile set search_path = '' as $$
begin
  perform app.end_live(s.id, case when s.ends_at <= now() and l.seen_at > s.ends_at - interval '30 seconds' then 'time' else 'gone' end)
    from public.live_view_sessions s join app.live_links l on l.session_id = s.id
    where s.id in (select o.id from public.live_view_sessions o where o.ended_at is null order by o.id for update)
      and not app.is_open(s, l);
  delete from app.asked_shots a where a.asked_at < now() - interval '11 days';
  return null;
end $$;
insert into app.jobs (name) values ('live');

---------------------------------------------------------------------------------------------------------- the switch

create function public.capture_switches() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can('capture.view') then
    raise exception 'forbidden';
  end if;
  return (select jsonb_build_object('live_sound', e.live_sound) from public.entities e where e.id = app.my_entity_id());
end $$;

create function public.live_sound_save(is_on boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_right('capture.manage');
begin
  if is_on is null then
    raise exception 'invalid';
  end if;
  update public.entities e set live_sound = is_on where e.id = me.entity_id and e.live_sound <> is_on;
  if found then
    perform app.write_audit(me.entity_id, me.id, 'Setting changed', 'company', me.entity_id,
      jsonb_build_object('Live view sound', case when is_on then 'Off' else 'On' end),
      jsonb_build_object('Live view sound', case when is_on then 'On' else 'Off' end), 'Live view sound');
  end if;
end $$;
grant execute on function public.capture_switches(), public.live_sound_save(boolean) to authenticated;
