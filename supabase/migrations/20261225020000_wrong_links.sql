-- M30: whoever tries many links that don't exist has to wait, as at the sign-in. Only wrong links count, by network
-- address, so an office behind one address isn't kept out by people who open their own invitations.

-- How long an address still waits, in seconds.
create function app.wrong_links_wait(from_ip text) returns int
language sql stable set search_path = '' as $$
  select coalesce((
    select ceil(extract(epoch from l.locked_until - now()))::int from app.limits l
    where l.key = 'wrong links:' || app.scrambled(from_ip) and l.locked_until > now()), 0);
$$;

create function app.count_wrong_link(from_ip text) returns void
language plpgsql volatile set search_path = '' as $$
begin
  if from_ip is not null then
    perform app.hit('wrong links:' || app.scrambled(from_ip), 20, '10 minutes', '15 minutes');
  end if;
end $$;

-- The address is optional, so that the website from before this change keeps working while the new one goes live.
drop function public.invite_open(text);
create function public.invite_open(link_hash text, from_ip text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  waits constant int := app.wrong_links_wait(from_ip);
  invitation constant public.invitations := app.open_invitation(link_hash);
begin
  if waits > 0 then
    return jsonb_build_object('wait_seconds', waits);
  elsif invitation.id is null then
    -- One that was used or is too old is no guess.
    if not exists (select from public.invitations i where i.token_hash = link_hash) then
      perform app.count_wrong_link(from_ip);
    end if;
    return null;
  end if;
  return (
    select jsonb_build_object(
      'company', e.name, 'role', r.name, 'user_number', u.user_number, 'username', l.username)
    from public.users u
    join public.entities e on e.id = u.entity_id
    join public.roles r on r.id = u.role_id
    join public.user_logins l on l.user_id = u.id
    where u.id = invitation.user_id);
end $$;

drop function public.export_shared(text);
create function public.export_shared(token text, from_ip text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  waits constant int := app.wrong_links_wait(from_ip);
  file jsonb;
begin
  if waits > 0 then
    return jsonb_build_object('wait_seconds', waits);
  end if;
  select jsonb_build_object('path', j.file_path, 'report', j.report, 'format', j.format,
      'made_on', (j.ready_at at time zone coalesce(app.zone_of(j.asked_by, null), 'Asia/Kolkata'))::date)
    into file
  from app.file_links k join public.export_jobs j on j.id = k.job_id join public.entities e on e.id = j.entity_id
  where k.token_hash = app.fingerprint(export_shared.token) and k.ends_at > now() and j.state = 'ready' and j.ends_at > now()
    and e.status = 'active';
  if file is null and not exists (select from app.file_links k where k.token_hash = app.fingerprint(export_shared.token)) then
    perform app.count_wrong_link(from_ip);
  end if;
  return file;
end $$;

revoke execute on function public.invite_open(text, text), public.export_shared(text, text) from public, anon, authenticated;
grant execute on function public.invite_open(text, text), public.export_shared(text, text) to service_role;
