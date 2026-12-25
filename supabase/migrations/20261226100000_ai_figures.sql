-- The figures at the top of the pages about AI assistants: what they did in the last 30 days, today included, in the
-- reader's own days. One's own, or everyone's for the Super Admin. And whether the reader may change anything at all, and may
-- open other people's timesheets, so that the page suggests no question that would only be refused.
create function public.ai_figures(everyone boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_me();
  zone constant text := coalesce(app.zone_of(me.id, null), 'Asia/Kolkata');
  today constant date := app.my_day(me);
begin
  if everyone and (app.role_of(me.id)).base <> 'super_admin' then
    raise exception 'forbidden';
  end if;
  return (
    with uses as materialized (
      select (a.created_at at time zone zone)::date as day, a.tool, a.kind, a.result = 'done' as done, a.created_at, a.person_id
      from public.ai_activity a
      where a.entity_id = me.entity_id and (everyone or a.person_id = me.id) and a.kind <> 'connection'
        and a.created_at >= (today - 29)::timestamp at time zone zone),
    days as (
      select d::date as day, count(u.day) filter (where u.done and u.kind = 'viewed') as viewed,
        count(u.day) filter (where u.done and u.kind = 'changed') as changed, count(u.day) filter (where not u.done) as stopped
      from generate_series(today - 29, today, interval '1 day') d left join uses u on u.day = d::date group by d)
    select jsonb_build_object(
      'viewed', sum(d.viewed), 'changed', sum(d.changed), 'stopped', sum(d.stopped),
      'may_change', not app.is_view_only(me), 'sees_sheets', (app.role_of(me.id)).base <> 'employee', 'people', (select count(distinct u.person_id) from uses u),
      'last_used_at', (select max(u.created_at) from uses u),
      'days', jsonb_agg(jsonb_build_object('day', d.day, 'viewed', d.viewed, 'changed', d.changed, 'stopped', d.stopped) order by d.day),
      'tools', (select coalesce(jsonb_agg(jsonb_build_object('tool', t.tool, 'times', t.times) order by t.times desc, t.tool), '[]')
        from (select u.tool, count(*) as times from uses u group by u.tool) t))
    from days d);
end $$;
revoke execute on function public.ai_figures(boolean) from public, anon;
grant execute on function public.ai_figures(boolean) to authenticated;
