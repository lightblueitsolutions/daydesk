-- M6: a tile of the wall says so when whoever is at the PC isn't monitored, instead of only that it can't be watched. The rest
-- of the function is as it was. A reader who doesn't see this person learns nothing new.
create or replace function public.live_wall(place uuid default null, page int default 1) returns jsonb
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
          'notMonitored', exists (select from public.users u where not u.is_monitored and u.id = any (people)
            and u.id = case when (s.pc).pc_use = 'personal' then (s.pc).person_id else
              (select x.person_id from public.pc_accounts x where x.id = (s.pc).signed_in_account_id) end),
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
