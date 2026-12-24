-- Until Zoho has reviewed the account, it takes 100 emails a day. Codes keep their share only when DayDesk knows the real limit
-- (04-architecture.md section 6.1). A later change raises it once the review is passed.
alter table public.platform_settings alter column daily_emails set default 100;
update public.platform_settings set daily_emails = 100;

-- With so few, 20 alerts handed out at once could use up what is kept for codes. So no more leave than there is room for.
create or replace function public.messages_take(channels text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  old app.outbox;
  batch uuid[];
  taken jsonb;
  room int;
begin
  for old in select o.* from app.outbox o where o.channel = any (channels)
      and (o.drop_at <= now() or (o.tries >= 2 and o.next_at <= now())) limit 100 for update skip locked loop
    perform app.close_message(old, 'failed', case when old.tries >= 2 then 'no_answer' else 'too_late' end);
  end loop;
  -- What can wait gets the first 80% of the day's emails, the rest is for codes and the like.
  select greatest(0, p.daily_emails * 80 / 100 - coalesce((select d.sent from app.email_days d where d.day = app.today()), 0))
    into room from public.platform_settings p;
  update app.outbox o set next_at = t.morning, drop_at = t.morning + interval '2 days'
    from (select (app.today() + 1)::timestamp at time zone 'Asia/Kolkata' as morning) t
    where o.id in (
      select w.id from app.outbox w where w.channel = 'email' and w.next_at <= now()
          and w.message in (select e.key from app.message_events e where e.can_wait)
        order by w.created_at, w.id offset room);
  loop
    batch := array(select o.id from app.outbox o where o.channel = any (channels) and o.next_at <= now() order by o.created_at, o.id limit 20
      for update skip locked);
    exit when cardinality(batch) = 0;
    -- Nobody can get these any more.
    for old in
      select o.* from app.outbox o where o.id = any (batch) and not exists (
        select from public.users u join public.user_logins l on l.user_id = u.id join public.entities e on e.id = u.entity_id
          where u.id = o.user_id and u.status = 'active' and e.status <> 'cancelled'
        union all select from public.entities e where e.id = o.entity_id and o.outside_email is not null and e.status <> 'cancelled'
        union all select from public.platform_admins a where a.id = o.admin_id and a.state = 'active')
    loop
      perform app.close_message(old, 'failed', 'no_reader');
    end loop;
    with these as (
      update app.outbox o set tries = o.tries + 1, next_at = now() + interval '10 minutes' where o.id = any (batch) returning o.*
    )
    select jsonb_agg(jsonb_build_object('id', t.id, 'channel', t.channel, 'event', t.event, 'message', t.message,
        'email', coalesce(l.email, a.email, t.outside_email), 'name', coalesce(u.first_name, a.name), 'company', e.name,
        'zone', coalesce(app.zone_of(u.id, null), e.time_zone, 'Asia/Kolkata'), 'words', app.words_of(e.id), 'facts', t.facts, 'link', t.link,
        'at', t.created_at, 'wording', (select jsonb_build_object('title', m.title, 'body', m.body) from public.message_templates m
          where m.entity_id = e.id and m.event = coalesce(t.facts ->> 'own_event', t.message)
            and m.channel = case when t.message = 'rule.reminder' then 'push_employee' else t.channel end),
        'browsers', case when t.channel = 'push' then (
          select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'public_key', s.public_key, 'secret', s.secret)), '[]')
          from app.browsers_of(u.id) s) end) order by t.created_at)
      into taken
      from these t
      left join public.users u on u.id = t.user_id
      left join public.user_logins l on l.user_id = u.id
      left join public.entities e on e.id in (u.entity_id, t.entity_id)
      left join public.platform_admins a on a.id = t.admin_id;
    exit when taken is not null;
  end loop;
  return coalesce(taken, '[]');
end $$;

-- Counts an email that has no line in a company's log: the console's codes, invitations, the hand-over, a new address.
create function public.email_sent() returns void
language sql security definer set search_path = '' as $$
  select app.count_email();
$$;
revoke execute on function public.email_sent() from public;
grant execute on function public.email_sent() to service_role;
