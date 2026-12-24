-- The emailed code is the last step of the console's sign-in. The owner paused it on 24 December 2026, until he says so
-- (docs/decision-log.md). This switch is changed by a reviewed database change only: no function here changes it, and neither
-- a browser nor DayDesk's server can. To need the code again:
--   update public.platform_settings set console_email_code = true;
alter table public.platform_settings add column console_email_code boolean not null default true;
comment on column public.platform_settings.console_email_code is
  'Whether the console''s sign-in needs the emailed code after the authenticator. Changed by a reviewed database change only.';
update public.platform_settings set console_email_code = false;

-- Ends a sign-in right after the authenticator or a backup code, and only while the emailed code is paused. False means
-- that the code is still needed. The database decides, whatever the website asks for.
create function public.console_sign_in_without_code(
  sign_in_hash text, new_session_hash text, from_ip text, device text
) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  sign_in constant public.platform_sign_ins := app.sign_in_on_its_way(sign_in_hash, 'code');
  who constant text := sign_in.admin_id::text;
begin
  if sign_in.id is null or coalesce((select s.console_email_code from public.platform_settings s), true)
    or app.console_locked(who, from_ip)
  then
    return false;
  end if;
  update public.platform_sign_ins set step = 'done', code_hash = null where id = sign_in.id;
  delete from app.limits where key in ('console:' || who, app.console_address(from_ip));
  insert into public.platform_sessions (admin_id, token_hash, second_step_at, ip, device)
    values (sign_in.admin_id, new_session_hash, sign_in.second_step_at, from_ip::inet, left(device, 80));
  perform app.write_platform_audit(
    sign_in.admin_id, 'Signed in', null, 'Without the emailed code', ip => from_ip, device => device);
  return true;
end $$;
revoke execute on function public.console_sign_in_without_code(text, text, text, text) from public;
grant execute on function public.console_sign_in_without_code(text, text, text, text) to service_role;
