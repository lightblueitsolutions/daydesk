-- M4: typing and mouse over a period, from the daily figures. The speeds themselves are worked out on the page, as on the
-- People list.

-- Everyone who is monitored and whom the person asking may see, 50 at a time, with what they typed and clicked from one
-- day to another. Without a first or a last day nothing limits it. Of all of them, not of these 50 alone: whether there was
-- any input, and the 12 who type fastest. `short` is the first name.
create function public.typing_period(from_day date, to_day date, page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  customer constant uuid := app.my_entity_id();
  mine constant uuid[] := app.my_person_ids();
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  end if;
  return (
    with input as (
      select d.person_id, sum(d.keys) as keys, sum(d.typing_keys) as typing_keys, sum(d.typing_min) as typing,
        sum(d.clicks) as clicks, sum(d.mouse_min) as mouse
      from unnest(mine) as m (id) join public.daily_summaries d on d.person_id = m.id
      where d.entity_id = customer and d.state <> 'no_data'
        and d.day between coalesce(from_day, '-infinity') and coalesce(to_day, 'infinity')
      group by d.person_id
    ),
    found as materialized (
      select u.user_number as number, trim(u.first_name || ' ' || u.last_name) as name, u.first_name as short, u.title,
        i.person_id is not null as known, i.keys, i.typing_keys, i.typing, i.clicks, i.mouse,
        row_number() over (order by lower(trim(u.first_name || ' ' || u.last_name)), u.user_number) as place
      from public.users u left join input i on i.person_id = u.id
      where u.entity_id = customer and u.id = any (mine) and u.is_monitored
        and (u.status <> 'deactivated' or i.person_id is not null)
    )
    select jsonb_build_object('found', count(*), 'any', coalesce(bool_or(f.keys + f.clicks + f.mouse > 0), false),
      'people', coalesce(jsonb_agg(jsonb_build_object('number', f.number, 'name', f.name, 'title', f.title,
          'input', case when f.known then jsonb_build_object('keys', f.keys, 'typing_keys', f.typing_keys,
            'typing', f.typing, 'clicks', f.clicks, 'mouse', f.mouse) end) order by f.place)
        filter (where f.place > (greatest(page, 1)::bigint - 1) * 50 and f.place <= greatest(page, 1)::bigint * 50), '[]'),
      'fastest', (select coalesce(jsonb_agg(to_jsonb(t) order by t.typing_keys::float / t.typing desc, t.name, t.number), '[]')
        from (select o.number, o.name, o.short, o.typing_keys, o.typing from found o where o.typing >= 5
          order by o.typing_keys::float / o.typing desc, o.name, o.number limit 12) t))
    from found f);
end $$;

grant execute on function public.typing_period(date, date, int) to authenticated;
