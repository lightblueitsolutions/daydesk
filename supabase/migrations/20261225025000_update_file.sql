-- M9: a PC that is told to update asks where the file is, and the file store keeps that file for as long.

-- Only for the version that this PC is told to install now, so a paused or stopped version is given to nobody.
create function public.device_update_link(device_key text, program_version text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  told constant text := app.update_command(app.pc_of_key(device_key)) -> 0 ->> 'version';
begin
  if told is null or told is distinct from device_update_link.program_version then
    raise exception 'invalid';
  end if;
  return jsonb_build_object('version', told);
end $$;
grant execute on function public.device_update_link(text, text) to anon;

create function public.program_in_use() returns text
language sql stable security definer set search_path = '' as $$
  select (app.this_rollout()).version;
$$;
grant execute on function public.program_in_use() to service_role;
