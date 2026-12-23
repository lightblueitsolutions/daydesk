-- A clip is a kept picture of the screen. So the promise that no screenshots are taken of someone holds for Record too, as
-- it already does for the Screenshot button. The rest of the function is as it was in 20261223200000_recordings.sql.
create or replace function public.record_start(pc uuid, screen_no int default 1, seconds int default 120) returns jsonb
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
  elsif (app.capture_for(on_pc, who.person_id)).shots_off then
    raise exception 'invalid' using detail = 'off';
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
