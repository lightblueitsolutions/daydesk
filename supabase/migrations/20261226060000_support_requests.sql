-- The Support page. A request goes to DayDesk as an email, which its help desk turns into a ticket. Nothing of it is kept here.

-- Counts one request of the person who is signed in, and answers where it goes. `refused` says why it can't be sent now.
create function public.support_ask() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant uuid := app.my_user_id();
  settings public.platform_settings;
  refused text;
begin
  if me is null then
    raise exception 'forbidden';
  end if;
  select * into settings from public.platform_settings;
  -- The last 20% of the day's emails is for codes and the like, as in messages_take.
  if (select d.sent from app.email_days d where d.day = app.today()) * 100 >= settings.daily_emails * 80 then
    refused := 'day_is_full';
  elsif (app.hit('support requests:' || me, 10, '1 day', '1 day')).wait_seconds > 0 then
    refused := 'too_many_tries';
  end if;
  return jsonb_build_object('to', settings.support_email, 'refused', refused);
end $$;
revoke execute on function public.support_ask() from public;
grant execute on function public.support_ask() to authenticated;
