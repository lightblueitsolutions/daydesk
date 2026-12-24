-- PCs are called devices from now on, in the names of the database too (docs/decision-log.md, 24 December 2026).
--
-- Nothing is lost: tables, columns, functions, rights and rules get their new names, and so do the few codes
-- that are stored in rows ('pcs.view', 'pc_silent' and the like). The functions below do what they did. Two of them learned a word:
-- an imported file may say "One person" and "Several people", and a USB stick's column is called usb_device, because "device" now
-- means the computer.
--
-- PC-031 becomes DEV-031, with the same digits, and is still found by its old number. What stays: everything the installed programs
-- send and receive, and the audit trail, which is never rewritten. The site that was there before and the one that comes after both
-- work through this change.

set local lock_timeout = '20s';
set local check_function_bodies = off;

do $$
begin
  -- The functions below are made from exactly these. If one was changed since, this change must be made again and not undo it.
  if (select md5(string_agg(concat_ws(' ', n.nspname, f.proname, f.proargnames::text, md5(f.prosrc)), ',' order by n.nspname collate "C", f.proname collate "C", f.pronargs, md5(f.prosrc)))
      from pg_proc f join pg_namespace n on n.oid = f.pronamespace where n.nspname in ('app', 'public') and f.prorettype <> 'event_trigger'::regtype) <> '1a5bcef028ce0b8968d88aae59e588e2' then
    raise exception 'A function was changed since this was written';
  end if;
end $$;

-- The site and the PCs go on meanwhile. All tables are taken in one moment, or none, so that nobody waits for each other in a circle.
do $$
declare
  every_table text := (select string_agg(c.oid::regclass::text, ', ' order by c.oid) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('app', 'public') and c.relkind in ('r', 'p') and not c.relispartition);
begin
  for turn in 1..600 loop
    begin
      execute format('lock table %s in access exclusive mode nowait', every_table);
      return;
    exception when lock_not_available then
      perform pg_sleep(0.1);
    end;
  end loop;
  raise exception 'The tables were busy for a minute';
end $$;

-- Functions whose arguments or columns get new names can't be changed in place. They come back below, with the same rights.
drop function app.account_in(public.pcs);
drop function app.account_in_use(public.pcs, jsonb);
drop function app.account_settings(public.pcs, uuid);
drop function app.alert_commands(public.pcs);
drop function app.apps_of(uuid, uuid, uuid, tstzrange);
drop function app.breaks_of(uuid, uuid, uuid, text, date, public.break_policies, tstzmultirange);
drop function app.came_back(public.pcs);
drop function app.capture_at(public.pcs, uuid, timestamp with time zone);
drop function app.capture_default(text);
drop function app.capture_for(public.pcs, uuid);
drop function app.clip_of_rule(public.pcs, public.rule_fires, uuid, timestamp with time zone, integer, integer);
drop function app.commands_for(public.pcs);
drop function app.covers(public.rules, public.pcs, uuid);
drop function app.credit(uuid, text, timestamp with time zone);
drop function app.day_known(uuid, uuid, uuid, date);
drop function app.day_of(uuid, uuid, timestamp with time zone);
drop function app.day_over(uuid, uuid, uuid, date);
drop function app.drop_private_between(public.pcs, tstzmultirange);
drop function app.drop_private_logs(public.pcs, timestamp with time zone[]);
drop function app.drop_spoiled(public.pcs, jsonb);
drop function app.end_assignment(uuid, uuid);
drop function app.finish_uninstall(public.pcs, uuid);
drop function app.fire_for(public.pcs, uuid, uuid, timestamp with time zone);
drop function app.fire_rule(public.rules, public.pcs, uuid, timestamp with time zone, jsonb, text, uuid);
drop function app.fire_rules(public.pcs, text, timestamp with time zone, jsonb, text);
drop function app.first_unlike(public.daily_summaries, app.usual, integer);
drop function app.flag(public.daily_summaries, text, text, uuid, timestamp with time zone, text, jsonb);
drop function app.frame_of(uuid, uuid, uuid, date);
drop function app.hours_of(uuid, uuid, date);
drop function app.is_for_pc(public.rules, public.pcs);
drop function app.is_machine(public.pcs, uuid, uuid);
drop function app.is_pc_of(uuid, uuid);
drop function app.is_private(uuid, uuid, timestamp with time zone);
drop function app.is_still_there(uuid, text, timestamp with time zone, uuid, uuid);
drop function app.know_machine(public.pcs, jsonb);
drop function app.live_commands(public.pcs);
drop function app.live_of_pc(public.pcs, uuid, text);
drop function app.log_credit(public.pcs, text, timestamp with time zone);
drop function app.logged(text[], uuid, uuid[], uuid[], integer, uuid);
drop function app.mark_idle(public.pcs, uuid, timestamp with time zone, timestamp with time zone, integer);
drop function app.may_record(public.pcs);
drop function app.maybe_number(public.pcs);
drop function app.minutes_of(uuid, uuid, uuid, tstzrange);
drop function app.new_path(uuid, uuid, timestamp with time zone, text);
drop function app.note_days(public.pcs, uuid, timestamp with time zone, timestamp with time zone);
drop function app.note_failed_signin(public.pcs, timestamp with time zone);
drop function app.note_places(public.pcs, jsonb, text);
drop function app.note_uninstall(public.pcs, uuid, text);
drop function app.notice_of(public.pcs);
drop function app.odd_hours(public.daily_summaries, app.usual);
drop function app.outside_private(public.pcs, timestamp with time zone);
drop function app.pc_card(public.pcs, uuid[]);
drop function app.pc_set_up(public.pcs);
drop function app.pc_settings(public.pcs);
drop function app.pc_to_manage(uuid);
drop function app.private_now(uuid);
drop function app.raise_alert(public.pcs, text, timestamp with time zone);
drop function app.record_commands(public.pcs);
drop function app.retire_pc(public.pcs);
drop function app.rule_commands(public.pcs);
drop function app.rule_holds(public.rules, uuid, uuid, timestamp with time zone, date);
drop function app.rules_about(public.pcs, uuid, uuid);
drop function app.rules_over(public.pcs, uuid);
drop function app.save_apps(public.pcs, jsonb);
drop function app.save_ends(public.pcs, jsonb);
drop function app.save_events(public.pcs, jsonb);
drop function app.save_fires(public.pcs, jsonb);
drop function app.save_hardware(public.pcs, jsonb);
drop function app.save_logs(public.pcs, jsonb);
drop function app.save_minutes(public.pcs, jsonb);
drop function app.save_notices(public.pcs, jsonb);
drop function app.save_prints(public.pcs, jsonb);
drop function app.save_said(public.pcs, jsonb);
drop function app.save_steady(public.pcs, jsonb);
drop function app.screens_of(public.pcs);
drop function app.seat_for(public.pcs);
drop function app.shown_to(public.pcs, text, timestamp with time zone);
drop function app.sum_day(uuid, uuid, uuid, date);
drop function app.tell_uninstall(public.pcs, public.uninstall_requests);
drop function app.timed_minutes(uuid, uuid, date, tstzrange, text, uuid[]);
drop function app.uninstall_command(public.pcs);
drop function app.update_command(public.pcs);
drop function app.wake_channel(uuid);
drop function app.would_have_fired(uuid, uuid[], uuid[], text, jsonb);
drop function app.zone_of(uuid, uuid);
drop function public.device_check_in(text, integer, text, timestamp with time zone, jsonb, timestamp with time zone);
drop function public.device_enrol(uuid, text, text, text, text, jsonb);
drop function public.live_start(uuid[], boolean);
drop function public.network_log(integer, text, date, date, text);
drop function public.pc_assign(uuid, text, text, uuid, uuid, text[]);
drop function public.pc_history(text);
drop function public.pc_is_same(uuid, boolean);
drop function public.pc_key_cancel(uuid);
drop function public.pc_logs(text);
drop function public.pc_page(text, timestamp with time zone);
drop function public.record_start(uuid, integer, integer);
drop function public.seats_request(uuid, integer, integer);

-- Tables and columns.
alter view app.alerts_i_see rename column pc_id to device_id;
alter table app.asked_shots rename column pc_id to device_id;
alter table app.days_to_sum rename column pc_id to device_id;
alter table app.refused_minutes rename column pc_id to device_id;
alter table app.rollout_pcs rename column pc_id to device_id;
alter table app.uploads rename column pc_id to device_id;
alter table app.wake_channels rename column pc_id to device_id;
alter table public.activity_minutes rename column pc_id to device_id;
alter table public.alerts rename column pc_id to device_id;
alter table public.anomaly_flags rename column pc_id to device_id;
alter table public.app_usage rename column pc_id to device_id;
alter table public.capture_settings rename column pc_use to device_use;
alter table public.capture_settings rename column pc_id to device_id;
alter table public.clipboard_events rename column pc_id to device_id;
alter table public.daily_summaries rename column pc_id to device_id;
alter table public.device_keys rename column pc_id to device_id;
alter table public.failed_signins rename column pc_id to device_id;
alter table public.idle_answers rename column pc_id to device_id;
alter table public.live_view_sessions rename column pc_id to device_id;
alter table public.location_snapshots rename column pc_id to device_id;
alter table public.network_events rename column pc_id to device_id;
alter table public.notice_confirmations rename column pc_id to device_id;
alter table public.pc_accounts rename column pc_id to device_id;
alter table public.pc_assignments rename column pc_id to device_id;
alter table public.pc_assignments rename column pc_use to device_use;
alter table public.pc_events rename column pc_id to device_id;
alter table public.pc_hardware rename column pc_id to device_id;
alter table public.pcs rename column pc_use to device_use;
alter table public.platform_settings rename column pc_list_price to device_list_price;
alter table public.platform_settings rename column pc_lowest_price to device_lowest_price;
alter table public.print_jobs rename column pc_id to device_id;
alter table public.private_time rename column pc_id to device_id;
alter table public.recordings rename column pc_id to device_id;
alter table public.recordings rename column pc_offline to device_offline;
alter table public.rule_fires rename column pc_id to device_id;
alter table public.rule_fires rename column for_pc to for_device;
alter table public.scan_events rename column pc_id to device_id;
alter table public.screenshots rename column pc_id to device_id;
alter table public.seat_requests rename column pc_seats to device_seats;
alter table public.subscriptions rename column pc_seats to device_seats;
alter table public.subscriptions rename column pc_price to device_price;
alter table public.uninstall_requests rename column pc_id to device_id;
alter table public.usage_events rename column pcs_reporting to devices_reporting;
alter table public.usb_events rename column pc_id to device_id;
alter table public.usb_events rename column device to usb_device;
alter table app.rollout_pcs rename to rollout_devices;
alter table public.pc_accounts rename to device_accounts;
alter table public.pc_assignments rename to device_assignments;
alter table public.pc_events rename to device_events;
alter table public.pc_hardware rename to device_hardware;
alter table public.pcs rename to devices;

-- Indexes, keys and rules of the tables, and those of each month's part.
do $$
declare one record;
begin
  for one in
    select c.conrelid::regclass as place, c.conname as was,
      regexp_replace(regexp_replace(c.conname, '^usb_events_device', 'usb_events_usb_device'), '(?<![a-z])pc(s?)(?![a-z])', 'device\1', 'g') as now_is
    from pg_constraint c join pg_namespace n on n.oid = c.connamespace
    where n.nspname in ('app', 'public') and c.conrelid <> 0 and c.conname ~ '(?<![a-z])pcs?(?![a-z])'
  loop
    execute format('alter table %s rename constraint %I to %I', one.place, one.was, left(one.now_is, 63));
  end loop;
  for one in
    select c.oid::regclass as place, c.relname as was, regexp_replace(c.relname, '(?<![a-z])pc(s?)(?![a-z])', 'device\1', 'g') as now_is
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('app', 'public') and c.relkind in ('i', 'I') and c.relname ~ '(?<![a-z])pcs?(?![a-z])'
  loop
    execute format('alter index %s rename to %I', one.place, left(one.now_is, 63));
  end loop;
end $$;

-- Triggers.
alter trigger pcs_came on public.devices rename to devices_came;
alter trigger pcs_went on public.devices rename to devices_went;
alter trigger pcs_follow on public.users rename to devices_follow;

-- Functions that get a new name.
alter function app.choose_first_pcs(public.program_rollouts) rename to choose_first_devices;
alter function app.guard_pc_place() rename to guard_device_place;
alter function app.my_pc_ids() rename to my_device_ids;
alter function app.pc_account_changed() rename to device_account_changed;
alter function app.pc_capture_ends() rename to device_capture_ends;
alter function app.pc_changed() rename to device_changed;
alter function app.pc_of_key(text) rename to device_of_key;
alter function app.pc_returned() rename to device_returned;
alter function app.pcs_came_or_went() rename to devices_came_or_went;
alter function app.pcs_follow_person() rename to devices_follow_person;
alter function app.pcs_of(uuid) rename to devices_of;
alter function app.raise_silent_pcs(timestamp with time zone) rename to raise_silent_devices;
alter function app.report_pcs(public.users, app.report_filter, integer, integer) rename to report_devices;
alter function app.rule_for_pc(public.rules, boolean, boolean, jsonb, text) rename to rule_for_device;
alter function app.scope_pcs(uuid, public.scope_items[], uuid[]) rename to scope_devices;
alter function app.silent_pcs(timestamp with time zone) rename to silent_devices;
alter function app.target_for_pc(text) rename to target_for_device;
alter function public.devices_log(text, integer) rename to peripherals_log;
alter function public.pc_account_match(uuid, uuid) rename to device_account_match;
alter function public.pc_choices() rename to device_choices;
alter function public.pcs_page(text, integer) rename to devices_page;

-- Who may see a row: the same rules, with the new names of the rights.
alter policy alerts_read on public.alerts
  using (((entity_id = ( SELECT app.my_entity_id() AS my_entity_id)) AND ( SELECT app.can('alerts.view'::text) AS can) AND (type <> ALL (( SELECT app.my_gone_alert_types() AS my_gone_alert_types)::text[])) AND (person_id IS DISTINCT FROM ( SELECT app.my_user_id() AS my_user_id)) AND
CASE
    WHEN (person_id IS NOT NULL) THEN (person_id = ANY (( SELECT app.my_person_ids() AS my_person_ids)::uuid[]))
    WHEN (device_id IS NOT NULL) THEN (device_id = ANY (( SELECT app.my_device_ids() AS my_device_ids)::uuid[]))
    ELSE ((((detail ->> 'project_id'::text))::uuid = ANY (( SELECT app.my_budget_project_ids() AS my_budget_project_ids)::uuid[])) AND (((detail ->> 'by'::text) = 'hours'::text) OR ( SELECT app.can('clients.view'::text) AS can)))
END));
alter policy capture_settings_read on public.capture_settings
  using (((entity_id = ( SELECT app.my_entity_id() AS my_entity_id)) AND ( SELECT app.can('capture.view'::text) AS can) AND ((level = ANY (ARRAY['company'::text, 'role'::text])) OR (location_id = ANY (( SELECT app.my_location_ids() AS my_location_ids)::uuid[])) OR (person_id = ANY (( SELECT app.my_person_ids() AS my_person_ids)::uuid[])) OR (device_id = ANY (( SELECT app.my_device_ids() AS my_device_ids)::uuid[])))));
alter policy device_keys_read on public.device_keys
  using (((entity_id = ( SELECT app.my_entity_id() AS my_entity_id)) AND ( SELECT app.can('devices.manage'::text) AS can)));
alter policy enrolment_codes_read on public.enrolment_codes
  using (((entity_id = ( SELECT app.my_entity_id() AS my_entity_id)) AND ( SELECT app.can('devices.manage'::text) AS can)));
alter policy notice_confirmations_read on public.notice_confirmations
  using (((entity_id = ( SELECT app.my_entity_id() AS my_entity_id)) AND ( SELECT app.can('devices.view'::text) AS can) AND
CASE
    WHEN (person_id IS NULL) THEN (device_id = ANY (( SELECT app.my_device_ids() AS my_device_ids)::uuid[]))
    ELSE (person_id = ANY (( SELECT app.my_person_ids() AS my_person_ids)::uuid[]))
END));
alter policy pc_accounts_read on public.device_accounts rename to device_accounts_read;
alter policy device_accounts_read on public.device_accounts
  using (((entity_id = ( SELECT app.my_entity_id() AS my_entity_id)) AND ( SELECT app.can('devices.view'::text) AS can) AND (device_id = ANY (( SELECT app.my_device_ids() AS my_device_ids)::uuid[])) AND ((person_id IS NULL) OR (person_id = ANY (( SELECT app.my_person_ids() AS my_person_ids)::uuid[])))));
alter policy pc_assignments_read on public.device_assignments rename to device_assignments_read;
alter policy device_assignments_read on public.device_assignments
  using (((entity_id = ( SELECT app.my_entity_id() AS my_entity_id)) AND ( SELECT app.can('devices.view'::text) AS can) AND (device_id = ANY (( SELECT app.my_device_ids() AS my_device_ids)::uuid[])) AND ((person_id IS NULL) OR (person_id = ANY (( SELECT app.my_person_ids() AS my_person_ids)::uuid[])))));
alter policy pc_events_read on public.device_events rename to device_events_read;
alter policy device_events_read on public.device_events
  using (((entity_id = ( SELECT app.my_entity_id() AS my_entity_id)) AND ( SELECT app.can('devices.view'::text) AS can) AND (device_id = ANY (( SELECT app.my_device_ids() AS my_device_ids)::uuid[]))));
alter policy pc_hardware_read on public.device_hardware rename to device_hardware_read;
alter policy device_hardware_read on public.device_hardware
  using (((entity_id = ( SELECT app.my_entity_id() AS my_entity_id)) AND ( SELECT app.can('devices.view'::text) AS can) AND (device_id = ANY (( SELECT app.my_device_ids() AS my_device_ids)::uuid[]))));
alter policy pcs_read on public.devices rename to devices_read;
alter policy devices_read on public.devices
  using (((entity_id = ( SELECT app.my_entity_id() AS my_entity_id)) AND ( SELECT app.can('devices.view'::text) AS can) AND (id = ANY (( SELECT app.my_device_ids() AS my_device_ids)::uuid[]))));
alter policy uninstall_requests_read on public.uninstall_requests
  using (((entity_id = ( SELECT app.my_entity_id() AS my_entity_id)) AND ( SELECT app.can('devices.manage'::text) AS can) AND (device_id = ANY (( SELECT app.my_device_ids() AS my_device_ids)::uuid[]))));

create or replace view app.alerts_i_see as
 SELECT a.id,
    a.entity_id,
    a.type,
    a.device_id,
    a.person_id,
    a.fired_at,
    a.count,
    a.created_at,
    a.updated_at,
    a.day,
    a.detail,
    a.delivery,
    a.state,
    a.resolved_by,
    a.resolved_at,
    a.notes,
    a.shown_at,
    a.rule_id
   FROM public.alerts a
  WHERE ((a.entity_id = ( SELECT app.my_entity_id() AS my_entity_id)) AND ( SELECT app.can('alerts.view'::text) AS can) AND (a.type <> ALL (( SELECT app.my_gone_alert_types() AS my_gone_alert_types)::text[])) AND (a.person_id = ANY (( SELECT app.my_person_ids() AS my_person_ids)::uuid[])) AND (a.person_id <> ( SELECT app.my_user_id() AS my_user_id)))
UNION ALL
 SELECT a.id,
    a.entity_id,
    a.type,
    a.device_id,
    a.person_id,
    a.fired_at,
    a.count,
    a.created_at,
    a.updated_at,
    a.day,
    a.detail,
    a.delivery,
    a.state,
    a.resolved_by,
    a.resolved_at,
    a.notes,
    a.shown_at,
    a.rule_id
   FROM public.alerts a
  WHERE ((a.entity_id = ( SELECT app.my_entity_id() AS my_entity_id)) AND ( SELECT app.can('alerts.view'::text) AS can) AND (a.person_id IS NULL) AND (a.device_id = ANY (( SELECT app.my_device_ids() AS my_device_ids)::uuid[])))
UNION ALL
 SELECT a.id,
    a.entity_id,
    a.type,
    a.device_id,
    a.person_id,
    a.fired_at,
    a.count,
    a.created_at,
    a.updated_at,
    a.day,
    a.detail,
    a.delivery,
    a.state,
    a.resolved_by,
    a.resolved_at,
    a.notes,
    a.shown_at,
    a.rule_id
   FROM public.alerts a
  WHERE ((a.entity_id = ( SELECT app.my_entity_id() AS my_entity_id)) AND ( SELECT app.can('alerts.view'::text) AS can) AND (a.person_id IS NULL) AND (a.device_id IS NULL) AND (((a.detail ->> 'project_id'::text))::uuid = ANY (( SELECT app.my_budget_project_ids() AS my_budget_project_ids)::uuid[])) AND (((a.detail ->> 'by'::text) = 'hours'::text) OR ( SELECT app.can('clients.view'::text) AS can)));

-- Codes that are stored in rows.
alter table app.counters drop constraint counters_kind_check;
alter table public.capture_settings drop constraint capture_settings_level_check;
alter table public.import_jobs drop constraint import_jobs_kind_check;
-- The switches for "changed at" and for the messages that follow a change stay off meanwhile: nothing happened in the business.
create function app.new_words(said jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select regexp_replace(said::text, '(?<!\\)"((?:[a-z]+_)*)pc(s?)((?:_[a-z]+)*)":', '"\1device\2\3":', 'g')::jsonb
$$;

do $$
declare place text;
begin
  foreach place in array array['public.role_permissions', 'public.capture_settings', 'public.alerts', 'public.alert_rules',
      'public.anomaly_flags', 'public.rules', 'public.notifications', 'public.message_templates', 'public.report_schedules',
      'public.export_jobs', 'public.import_jobs', 'app.uploads'] loop
    execute format('alter table %s disable trigger user', place);
  end loop;
end $$;

insert into app.permissions
  select (jsonb_populate_record(p, jsonb_build_object('key', replace(p.key, 'pcs.', 'devices.')))).* from app.permissions p where p.key like 'pcs.%';
update public.role_permissions r set permission = replace(r.permission, 'pcs.', 'devices.') where r.permission like 'pcs.%';
delete from app.permissions p where p.key like 'pcs.%';

update app.counters c set kind = 'device' where c.kind = 'pc';
alter table public.alerts drop constraint alerts_type_fkey;
alter table public.alert_rules drop constraint alert_rules_type_fkey;
update app.alert_types t set type = 'device_silent', name = 'Device silent' where t.type = 'pc_silent';
update app.alert_types t set name = 'Failed device sign-ins' where t.type = 'failed_signins';
update public.alerts a set type = 'device_silent' where a.type = 'pc_silent';
update public.alert_rules r set type = 'device_silent' where r.type = 'pc_silent';
alter table public.alerts add constraint alerts_type_fkey foreign key (type) references app.alert_types (type);
alter table public.alert_rules add constraint alert_rules_type_fkey foreign key (type) references app.alert_types (type);
update public.capture_settings s set level = 'device' where s.level = 'pc';
update app.capture_past p set setting = app.new_words(p.setting) || case when p.setting ->> 'level' = 'pc' then '{"level": "device"}' else '{}' end::jsonb
  where p.setting <> app.new_words(p.setting);
update public.import_jobs j set kind = 'devices' where j.kind = 'pcs';
update public.report_schedules s set report = 'devices' where s.report = 'pcs';
update public.export_jobs j set report = 'devices' where j.report = 'pcs';

update app.message_events e set placeholders = array_replace(e.placeholders, 'pc_name', 'device_name') where 'pc_name' = any (e.placeholders);
-- A name may have been typed with spaces around it.
update public.message_templates t set title = regexp_replace(t.title, '\{\{(\s*)pc_name(\s*)\}\}', '{{\1device_name\2}}', 'g'),
    body = regexp_replace(t.body, '\{\{(\s*)pc_name(\s*)\}\}', '{{\1device_name\2}}', 'g')
  where t.title ~ '\{\{\s*pc_name\s*\}\}' or t.body ~ '\{\{\s*pc_name\s*\}\}';

update public.alerts a set detail = app.new_words(a.detail) where a.detail <> app.new_words(a.detail);
update public.anomaly_flags f set detail = app.new_words(f.detail) where f.detail <> app.new_words(f.detail);
update public.rules r set conditions = app.new_words(r.conditions), trigger = app.new_words(r.trigger), actions = app.new_words(r.actions)
  where (r.conditions, r.trigger, r.actions) is distinct from (app.new_words(r.conditions), app.new_words(r.trigger), app.new_words(r.actions));
update public.notifications n set facts = app.new_words(n.facts) where n.facts <> app.new_words(n.facts);
update public.export_jobs j set filters = app.new_words(j.filters), reached = app.new_words(j.reached)
  where (j.filters, j.reached) is distinct from (app.new_words(j.filters), app.new_words(j.reached));
update public.export_jobs j set reached = jsonb_set(j.reached, '{step}', '"report devices"') where j.reached ->> 'step' = 'report pcs';
-- The numbers that a message or an email will still say.
create function app.new_numbers(facts jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select regexp_replace(facts::text, '"PC-(\d{3,9})"', '"DEV-\1"', 'g')::jsonb
$$;
update public.notifications n set facts = app.new_numbers(n.facts) where n.facts <> app.new_numbers(n.facts);
update app.outbox o set facts = app.new_numbers(o.facts) where o.facts <> app.new_numbers(o.facts);
drop function app.new_numbers(jsonb);
-- What kind of alert, and which report, they say: a digest holds a list of them.
create function app.new_codes(facts jsonb) returns jsonb language sql immutable set search_path = '' as $$
  select regexp_replace(facts::text, '(?<!\\)"type": "pc_silent"', '"type": "device_silent"', 'g')::jsonb
    || case when facts ->> 'name' = 'pcs' then '{"name": "devices"}' else '{}' end::jsonb
$$;
update public.notifications n set facts = app.new_codes(n.facts)
  where n.facts::text like '%"pc\_silent"%' or (n.event in ('report_ready', 'report_failed') and n.facts ->> 'name' = 'pcs');
update app.outbox o set facts = app.new_codes(o.facts)
  where o.facts::text like '%"pc\_silent"%' or (o.event in ('report_ready', 'report_failed') and o.facts ->> 'name' = 'pcs');
drop function app.new_codes(jsonb);
update public.import_jobs j set rows = app.new_words(j.rows) where j.rows <> app.new_words(j.rows);
update app.outbox o set facts = app.new_words(o.facts) where o.facts <> app.new_words(o.facts);
update app.uploads u set "row" = app.new_words(u."row") where u."row" <> app.new_words(u."row");
update app.console_requests r set answer = app.new_words(r.answer) where r.answer <> app.new_words(r.answer);

do $$
declare place text;
begin
  foreach place in array array['public.role_permissions', 'public.capture_settings', 'public.alerts', 'public.alert_rules',
      'public.anomaly_flags', 'public.rules', 'public.notifications', 'public.message_templates', 'public.report_schedules',
      'public.export_jobs', 'public.import_jobs', 'app.uploads'] loop
    execute format('alter table %s enable trigger user', place);
  end loop;
end $$;
drop function app.new_words(jsonb);

-- PC-031 is DEV-031 from now on. In the audit trail it keeps the number that it had then.
alter table public.devices alter column number set expression as (
  'DEV-' || lpad(sequence::text, greatest(3, length(sequence::text)), '0'));

-- Whoever still looks for pc-031, in small letters, means dev-031. Nothing for anything else.
create function app.number_now(typed text) returns text language sql immutable set search_path = '' as $$
  select 'dev-' || (regexp_match(typed, '^pc-(\d{3,9})$'))[1];
$$;
alter table app.counters add constraint counters_kind_check CHECK ((kind = ANY (ARRAY['device'::text, 'seat_request'::text, 'project'::text, 'task'::text, 'recording'::text, 'uninstall'::text, 'template'::text, 'client'::text, 'dispute'::text, 'rule'::text])));
alter table public.capture_settings add constraint capture_settings_level_check CHECK ((level = ANY (ARRAY['company'::text, 'location'::text, 'role'::text, 'person'::text, 'device'::text])));
alter table public.import_jobs add constraint import_jobs_kind_check CHECK ((kind = ANY (ARRAY['users'::text, 'devices'::text, 'tasks'::text, 'apps'::text])));

-- What the tables and columns are for, in the new words.
comment on column app.apps_seen.is_used is 'A device has used it. The others were only typed into a list.';
comment on table app.machines is 'One row for each physical device of a customer, with its device ID.';
comment on column app.machines.number is 'The device ID: 16 random digits that say nothing about the device.';
comment on column app.machines.parts is 'Codes of its system UUID, main board, serial number and network card. Each is made from the code that the device sent and from the customer, so two customers'' can''t be compared.';
comment on table app.uploads is 'Files that a device asked a place for. Kept for as long as the device could send the same one again.';
comment on table public.activity_minutes is 'One row for each minute of a device. Counts only: which keys were pressed is never sent or kept.';
comment on column public.activity_minutes.person_id is 'Empty on a shared device, and for a Windows account that isn''t matched yet.';
comment on column public.alerts.person_id is 'The person the device belonged to when it reported this. Empty for a device without one person.';
comment on column public.anomaly_flags.mark is 'What tells two flags of one kind on one day apart: the ID that the device gave it, or the app.';
comment on table public.capture_settings is 'One row for each setting that someone made. Without a row for the kind of device, app.capture_default holds.';
comment on table public.daily_summaries is 'One row for each person and day, or for a device when nobody is credited. Screens read this, not the minutes.';
comment on column public.daily_summaries.area_id is 'Where the device stood, which decides who sees a day that belongs to nobody.';
comment on column public.entities.timer_idle_pause is 'Whether task timers pause while the device is idle. A project and a task can say otherwise.';
comment on column public.entities.location_since is 'Since when it is noted where devices are. Empty while that is off, as it is at first.';
comment on table public.failed_signins is 'Each wrong Windows password. No account name: no account on that device has the name that was typed.';
comment on table public.idle_answers is 'What someone said they were doing while their device was idle. It changes no figure: idle stays idle.';
comment on table public.live_view_sessions is 'Who watched which device, when and for how long. Nothing of what they saw.';
comment on column public.live_view_sessions.person_id is 'Who was at the device when it started. The view shows nobody else.';
comment on table public.location_snapshots is 'About where a device was, from its network. No place: it wasn''t known.';
comment on table public.network_events is 'Each connection of a device, and each time without internet (drop). No end: it still goes on.';
comment on table public.device_accounts is 'The Windows accounts of each device. On an employee-owned device only the chosen work accounts are ever here.';
comment on column public.device_assignments.account_id is 'Empty for the device as a whole. Filled for one Windows account of a multi-user device.';
comment on column public.device_hardware.form is 'What kind of device it is. Empty when the device doesn''t say.';
comment on column public.devices.clock_offset_seconds is 'How far ahead the device''s own clock is. Every time we keep is server time.';
comment on column public.devices.settings is 'What the device was last told, worked out here. The version goes up when it changes.';
comment on column public.devices.machine_id is 'Which physical device it is. A program before 0.1.12 can''t tell at the install, so then it is empty until the device is set up.';
comment on column public.devices.maybe_machine_id is 'The device that it may be, as only some of its parts are the same. An Admin says whether it is.';
comment on column public.devices.not_machine_id is 'The device that it isn''t, as an Admin said.';
comment on column public.print_jobs.person_id is 'Empty on a shared device, and for a Windows account that isn''t matched yet.';
comment on column public.recordings.person_id is 'Who was at the device when it was asked for. The clip shows nobody else.';
comment on column public.recordings.device_offline is 'Why it failed, when the device was offline.';
comment on column public.recordings.screen_text is 'What the device read during the clip, each line once.';
comment on column public.rule_fires.sent_id is 'The ID by which the device knows it. What the site judged has its own ID here.';
comment on column public.rule_fires.for_device is 'Judged by the site, so the device still has to hear of it to do its part.';
comment on column public.rules.changed_at is 'When a device has to hear of it again. Firing changes nothing for a device.';
comment on column public.screenshots.person_id is 'Empty on a shared device, and for a Windows account that isn''t matched yet.';
comment on column public.screenshots.blur_reason is 'Why someone blurred it afterwards. Empty when the device blurred it, as its settings said.';
comment on column public.screenshots.screen_text is 'What the device read on it, one line for each line on the screen. Empty text: there was none to read. Nothing: it could not be read, or the picture is blurred.';
comment on column public.task_checks.is_work_account is 'Seen in the work account of a device that belongs to the employee.';
comment on column public.timer_entries.idle_from is 'From when on idle minutes of the device count as a pause. Empty while they don''t.';
comment on column public.timer_entries.resumed_at is 'When the person last said that they were there, while the device said that it was idle.';
comment on column public.timer_entries.checked_at is 'When the minutes of the device were last looked at.';
comment on column public.timer_entries.resumes is 'Each time the person said that they were there, while the device said that it was idle or in Private time.';
comment on column public.timer_entries.look_again is 'Its device told of a Private time after it was stopped.';
comment on column public.timesheets.with_activity is 'Whether it was filled from the device too when it was submitted.';
comment on column public.uninstall_requests.typed_number is 'The User ID that was typed at the device. It only picks who gets the code.';

-- The functions, as they were, with the new names.

create function app.account_in(device public.devices)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select a.fingerprint from public.device_accounts a where a.id = device.signed_in_account_id;
$function$;
revoke all on function app.account_in(public.devices) from public, anon, authenticated, service_role;

create function app.account_in_use(device public.devices, account jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  print constant text := account ->> 'fingerprint';
  called constant text := trim(account ->> 'name');
  found_account public.device_accounts;
begin
  if account is null or jsonb_typeof(account) = 'null' or device.seat_state <> 'ok' then
    return null;
  end if;
  if coalesce(print !~ '^[0-9a-f]{64}$', true) or coalesce(char_length(called), 0) not between 1 and 120 then
    raise exception 'invalid';
  end if;
  select * into found_account from public.device_accounts a where a.device_id = device.id
    and (a.fingerprint = print or (a.fingerprint is null and app.is_account(called, a.name)))
    order by a.fingerprint is null limit 1;
  if found_account.id is null then
    if device.ownership = 'employee' or (select count(*) >= 200 from public.device_accounts a where a.device_id = device.id) then
      return null;
    end if;
    insert into public.device_accounts (entity_id, device_id, name, fingerprint, last_used_at)
      values (device.entity_id, device.id, called, print, now()) returning * into found_account;
    if device.device_use = 'multi_user' then
      perform app.raise_alert(device, 'unmatched_account', now());
    end if;
  elsif found_account.fingerprint is null or found_account.name <> called
    or coalesce(found_account.last_used_at < now() - interval '1 hour', true)
  then
    update public.device_accounts a set fingerprint = print, name = called, last_used_at = now() where a.id = found_account.id;
  end if;
  return found_account.id;
end $function$;
revoke all on function app.account_in_use(public.devices, jsonb) from public, anon, authenticated, service_role;

create function app.account_settings(device public.devices, person uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  account constant jsonb := app.account_settings(person);
  -- The same for every rule, so asked once.
  capture public.capture_settings;
  rules jsonb;
begin
  if account ->> 'record' is distinct from 'true' then
    return account;
  end if;
  capture := app.capture_for(device, person);
  rules := (
    with covering as materialized (select r from app.rules_over(device, person) r where app.is_for_device(r, device)),
      them as materialized (select app.has_my_day(person) as shows, app.working_hours(person) as hours,
        coalesce(app.zone_of(person, device.id), 'Asia/Kolkata') as zone where exists (select from covering))
    select jsonb_agg(app.rule_for_device(c.r, not capture.shots_off, t.shows, t.hours, t.zone) order by (c.r).sequence) from covering c cross join them t);
  return account || jsonb_build_object('screenshots',
      case when not capture.shots_off then jsonb_build_object('everyMinutes', capture.shot_minutes, 'blur', capture.blur) end)
    || case when rules is not null then jsonb_build_object('rules', rules) else '{}' end;
end $function$;
revoke all on function app.account_settings(public.devices, uuid) from public, anon, authenticated, service_role;

create function app.alert_commands(device public.devices)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  reader constant uuid := case when app.may_record(device) then app.shown_to(device, app.account_in(device), now()) end;
begin
  if reader is null then
    return '[]';
  end if;
  -- An array, because a list of rows could be worked out more than once, with five others each time.
  update public.alerts a set shown_at = now() where a.id = any (array(
    select n.id from public.alerts n where n.entity_id = device.entity_id and n.person_id = reader and n.state = 'new'
      -- The window of a removal says itself that it was reported, and a rule says itself whether the person is told.
      and n.type not in ('uninstall', 'rule') and app.is_told(n.type) and n.created_at > now() - interval '1 day' and n.shown_at is null
      and not exists (select from public.alerts s where s.entity_id = device.entity_id and s.person_id = reader and s.state = 'new'
        and s.created_at > now() - interval '1 day' and s.shown_at > now() - interval '10 minutes')
    order by n.fired_at desc, n.id limit 5 for no key update skip locked));
  return (select coalesce(jsonb_agg(app.alert_facts(a) || jsonb_build_object('name', 'alert', 'id', a.id, 'words', app.words_of(a.entity_id))
      order by a.fired_at, a.id), '[]')
    from public.alerts a where a.entity_id = device.entity_id and a.person_id = reader and a.state = 'new'
      and a.created_at > now() - interval '1 day' and a.shown_at > now() - interval '10 minutes');
end $function$;
revoke all on function app.alert_commands(public.devices) from public, anon, authenticated, service_role;

create or replace function app.alert_facts(alert public.alerts)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_strip_nulls(jsonb_build_object('type', alert.type, 'at', alert.fired_at, 'count', alert.count, 'detail', alert.detail,
    'zone', coalesce(app.zone_of(alert.person_id, alert.device_id), 'Asia/Kolkata'),
    'who', (select app.full_name(u) from public.users u where u.id = alert.person_id),
    'device', (select p.number from public.devices p where p.id = alert.device_id),
    'project', (select p.code from public.projects p where p.entity_id = alert.entity_id and p.id = (alert.detail ->> 'project_id')::uuid),
    'task', (select t.code from public.tasks t where t.entity_id = alert.entity_id and t.id = (alert.detail ->> 'task_id')::uuid)));
$function$;

create or replace function app.alert_location(alert public.alerts)
 RETURNS uuid
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select case when alert.person_id is null or alert.type = 'device_silent' or alert.detail ->> 'rule_type' = 'offline' then
      (select p.location_id from public.devices p where p.id = alert.device_id)
    else (select u.home_location_id from public.users u where u.id = alert.person_id) end;
$function$;

create or replace function app.approve_uninstall(asked public.uninstall_requests, typed_code_hash text, actor uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  sent public.sign_in_codes;
  wrong_left int;
begin
  update public.sign_in_codes c set tries = c.tries + 1
    where c.entity_id = asked.entity_id and c.uninstall_id = asked.id and c.used_at is null and c.expires_at > now()
    returning c.* into sent;
  wrong_left := case when sent.id is null or sent.tries > 3 or not app.can_be_approved(asked) then 0
    when sent.code_hash is distinct from typed_code_hash then 3 - sent.tries end;
  if wrong_left is not null then
    perform app.note_uninstall(p, actor, 'wrong code · ' || asked.number) from public.devices p where p.id = asked.device_id;
    return wrong_left;
  end if;
  update public.sign_in_codes c set used_at = now() where c.id = sent.id;
  update public.uninstall_requests r set state = 'approved', approved_at = now() where r.id = asked.id;
  perform app.write_audit(asked.entity_id, asked.approver_id, 'Uninstall', 'device', asked.device_id, null, null,
    (select format('Approved uninstall on %s · %s', p.number, asked.number) from public.devices p where p.id = asked.device_id));
  return null;
end $function$;

create function app.apps_of(customer uuid, person uuid, device uuid, hours tstzrange)
 RETURNS TABLE(minute_at timestamp with time zone, kind text, name text, detail text, seconds numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
 SET enable_nestloop TO 'off'
AS $function$
  with pieces as materialized (
    select a.device_id, a.started_at, a.ended_at, a.app_name, a.site_host, coalesce(a.site_address, a.window_title) as detail
    from public.app_usage a
    where person is not null and a.entity_id = customer and a.person_id = person
      and a.started_at > lower(hours) - interval '1 hour' and a.started_at < upper(hours)
    union all
    select a.device_id, a.started_at, a.ended_at, a.app_name, a.site_host, coalesce(a.site_address, a.window_title)
    from public.app_usage a
    where person is null and a.entity_id = customer and a.device_id = device and a.person_id is null
      and a.started_at > lower(hours) - interval '1 hour' and a.started_at < upper(hours)
  ),
  cut as materialized (
    select p.*, g.at from pieces p
    cross join lateral generate_series(date_trunc('minute', p.started_at), p.ended_at, interval '1 minute') g (at)
    where p.ended_at > g.at
  ),
  mine as materialized (select * from app.minutes_of(customer, person, device, hours) m where m.state = 'active')
  select m.minute_at, case when p.site_host is null then 'app' else 'site' end, coalesce(app.without_www(p.site_host), p.app_name),
    p.detail, extract(epoch from least(p.ended_at, m.minute_at + interval '1 minute') - greatest(p.started_at, m.minute_at))
  from cut p join mine m on m.minute_at = p.at and m.device_id = p.device_id;
$function$;
revoke all on function app.apps_of(uuid, uuid, uuid, tstzrange) from public, anon, authenticated, service_role;

create or replace function app.asked_shot_done()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  update app.asked_shots a set done_at = now() where a.id = new.media_id and a.device_id = new.device_id;
  return null;
end $function$;

create or replace function app.below_lowest(plan public.subscriptions)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select plan.price = 'custom' and (
    coalesce(plan.device_seats > 0 and plan.device_price < s.device_lowest_price, false)
    or coalesce(plan.work_seats > 0 and plan.work_price < s.work_lowest_price, false))
  from public.platform_settings s;
$function$;

create function app.breaks_of(customer uuid, person uuid, device uuid, zone text, day date, rule public.break_policies, gone tstzmultirange, OUT away tstzmultirange, OUT breaks tstzmultirange, OUT lunch tstzrange)
 RETURNS record
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
begin
  select coalesce(range_agg(g) filter (where upper(g) - lower(g) between interval '20 minutes' and interval '2 hours'), '{}'),
      coalesce(range_agg(g) filter (where upper(g) - lower(g) < interval '20 minutes'
        and upper(g) - lower(g) > rule.short_break_minutes * interval '1 minute'), '{}')
    into away, breaks from unnest(gone) g;
  select a into lunch from unnest(away) a
    join public.lunch_windows w on w.entity_id = customer and w.location_id = coalesce(
      (select u.home_location_id from public.users u where u.id = person), (select p.location_id from public.devices p where p.id = device))
    cross join (values (breaks_of.day - 1), (breaks_of.day), (breaks_of.day + 1)) o (day)
    cross join lateral (select a * tstzrange((o.day + w.from_minute * interval '1 minute') at time zone zone,
      (o.day + w.to_minute * interval '1 minute') at time zone zone) as shared) s
    where not isempty(s.shared) order by upper(s.shared) - lower(s.shared) desc, lower(a) limit 1;
  if lunch is not null then
    breaks := breaks + tstzmultirange(lunch);
  end if;
end $function$;
revoke all on function app.breaks_of(uuid, uuid, uuid, text, date, public.break_policies, tstzmultirange) from public, anon, authenticated, service_role;

create function app.came_back(device public.devices)
 RETURNS public.devices
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  had public.device_assignments;
  place public.areas;
begin
  perform app.hold_seats(device.entity_id);
  select * into had from public.device_assignments a where a.entity_id = device.entity_id and a.device_id = device.id and a.account_id is null
    order by a.starts_at desc limit 1;
  -- A one-person device stands where its person does, also when they have moved since.
  select a.* into place from public.areas a join public.locations l on l.entity_id = a.entity_id and l.id = a.location_id and l.is_active
    where a.entity_id = device.entity_id and a.is_active and a.id = case when had.person_id is null then had.area_id
      else (select u.area_id from public.users u where u.entity_id = device.entity_id and u.id = had.person_id and u.status <> 'deactivated') end;
  -- Someone may have taken it off everybody before, and then nobody gets it back.
  if place.id is null or had.ends_at not in (device.last_seen_at, device.removed_at) then
    update public.devices p set removed_at = null where p.id = device.id;
    update public.devices p set machine_id = null, not_machine_id = device.machine_id
      where p.entity_id = device.entity_id and p.machine_id = device.machine_id and p.sequence > device.sequence;
  else
    -- It had a seat, and gets it back before the later one, which waits if there is none for both.
    update public.devices p set seat_state = case when p.id = device.id then 'ok' when p.seat_state = 'ok' then 'waiting' else p.seat_state end,
        removed_at = case when p.id <> device.id then p.removed_at end,
        machine_id = case when p.id = device.id then p.machine_id end,
        not_machine_id = case when p.id = device.id then p.not_machine_id else device.machine_id end,
        device_use = case when p.id = device.id then had.device_use else p.device_use end,
        ownership = case when p.id = device.id then had.ownership else p.ownership end,
        person_id = case when p.id = device.id then had.person_id else p.person_id end,
        location_id = case when p.id = device.id then place.location_id else p.location_id end,
        area_id = case when p.id = device.id then place.id else p.area_id end
      where p.entity_id = device.entity_id and p.machine_id = device.machine_id and p.sequence >= device.sequence;
    update public.device_accounts c set person_id = a.person_id from public.device_assignments a join public.users u on u.id = a.person_id
      where c.device_id = device.id and a.entity_id = device.entity_id and a.device_id = device.id and a.account_id = c.id
        and a.ends_at in (device.last_seen_at, device.removed_at) and u.status <> 'deactivated';
    -- What it kept while it was out of contact goes to whoever had it.
    update public.device_assignments a set starts_at = greatest(had.ends_at, (select max(e.ends_at) from public.device_assignments e
        where e.entity_id = a.entity_id and e.device_id = a.device_id and e.account_id is not distinct from a.account_id))
      where a.entity_id = device.entity_id and a.device_id = device.id and a.ends_at is null;
  end if;
  select * into device from public.devices p where p.id = device.id;
  perform app.write_audit(device.entity_id, null, 'Device is another one', 'device', device.id, null, null,
    device.number || ' is in contact again, so it goes on as it was', 'system');
  return device;
end $function$;
revoke all on function app.came_back(public.devices) from public, anon, authenticated, service_role;

create function app.capture_at(device public.devices, person uuid, at timestamp with time zone)
 RETURNS public.capture_settings
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select s.* from (
    select c.* from (
      select n.* from public.capture_settings n where n.entity_id = device.entity_id and n.updated_at <= at
      union all
      select r.* from app.capture_past p cross join lateral jsonb_populate_record(null::public.capture_settings, p.setting) r
        where p.entity_id = device.entity_id and p.until_at > at and r.updated_at <= at) c
    where c.person_id = person or c.device_id = device.id or c.location_id = device.location_id or c.device_use = device.device_use
      or c.role_id = (select u.role_id from public.users u where u.id = person)
    union all
    select (jsonb_populate_record(null::public.capture_settings, jsonb_build_object('level', 'default',
      'shot_minutes', app.capture_default(device.device_use), 'blur', false, 'shots_off', false))).*) s
  order by array_position(array['person', 'device', 'role', 'location', 'company', 'default'], s.level) limit 1;
$function$;
revoke all on function app.capture_at(public.devices, uuid, timestamp with time zone) from public, anon, authenticated, service_role;

create function app.capture_default(device_use text)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case when device_use = 'shared' then 15 else 5 end;
$function$;
revoke all on function app.capture_default(text) from public, anon, authenticated, service_role;

create function app.capture_for(device public.devices, person uuid)
 RETURNS public.capture_settings
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select s.* from app.capture_at(device, person, now()) s;
$function$;
revoke all on function app.capture_for(public.devices, uuid) from public, anon, authenticated, service_role;

create or replace function app.capture_target(me public.users, level text, target text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  people constant uuid[] := app.my_person_ids();
  my_devices constant uuid[] := app.my_device_ids();
  places constant uuid[] := app.my_location_ids();
  named text;
  mine boolean := false;
begin
  case level
    when 'company' then
      named := case target when 'personal' then 'One-person devices' when 'multi_user' then 'Multi-user devices'
        when 'shared' then 'Shared devices' end;
    when 'person' then
      select trim(u.first_name || ' ' || u.last_name), u.id = me.id into named, mine from public.users u
        where u.entity_id = me.entity_id and u.id::text = target and u.id = any (people);
    when 'device' then
      select p.number, app.is_device_of(p.id, me.id) into named, mine from public.devices p
        where p.entity_id = me.entity_id and p.id::text = target and p.id = any (my_devices) and p.device_use is not null;
    when 'role' then
      select r.name, r.id = me.role_id into named, mine from public.roles r where r.entity_id = me.entity_id and r.id::text = target;
    when 'location' then
      select l.name into named from public.locations l
        where l.entity_id = me.entity_id and l.id::text = target and l.id = any (places);
    else
      raise exception 'invalid: level';
  end case;
  if named is null then
    raise exception 'not_found';
  elsif mine then
    raise exception 'own_monitoring';
  end if;
  return named;
end $function$;

create or replace function app.captured_tables()
 RETURNS TABLE(kind text, name text, moment text, has_files boolean)
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  values ('screenshot', 'screenshots', 'taken_at', true), ('recording', 'recordings', 'asked_at', true),
    ('page', 'print_pages', null, true),
    ('activity', 'activity_minutes', 'minute_at', false), ('activity', 'app_usage', 'started_at', false),
    ('activity', 'daily_summaries', 'day', false), ('activity', 'idle_answers', 'started_at', false),
    ('activity', 'private_time', 'started_at', false), ('activity', 'device_events', 'happened_at', false),
    ('activity', 'alerts', 'fired_at', false), ('activity', 'rule_fires', 'fired_at', false),
    ('activity', 'anomaly_flags', 'day', false),
    ('clipboard', 'clipboard_events', 'happened_at', false),
    ('log', 'usb_events', 'happened_at', false), ('log', 'scan_events', 'happened_at', false),
    ('log', 'network_events', 'started_at', false), ('log', 'failed_signins', 'happened_at', false),
    ('log', 'location_snapshots', 'happened_at', false), ('log', 'print_jobs', 'printed_at', false);
$function$;

create or replace function app.check_timer(entry public.timer_entries)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  person constant public.users := (select u from public.users u where u.id = entry.person_id);
  task constant public.tasks := (select t from public.tasks t where t.id = entry.task_id);
  begins constant timestamptz := greatest(entry.started_at, person.task_check_from,
    (select e.task_check_from from public.entities e where e.id = entry.entity_id));
  hours constant tstzrange := tstzrange(begins, greatest(begins, coalesce(entry.ended_at, app.clock())));
  names constant text[] := app.expected_on(task);
  limits record;
  on_times tstzmultirange;
  with_private tstzmultirange;
  found_now jsonb;
begin
  -- Without an expected list there is nothing to compare with.
  if not app.is_checked(person) or names = '{}' or isempty(hours) then
    return;
  end if;
  limits := app.limits_for(person, task);
  select coalesce(range_agg(tstzrange(s.from_at, coalesce(s.to_at, upper(hours)))) filter (where s.kind = 'work'), '{}')
        * tstzmultirange(hours),
      coalesce(range_agg(tstzrange(s.from_at, coalesce(s.to_at, upper(hours)))), '{}') * tstzmultirange(hours)
    into on_times, with_private from public.timer_segments s
    where s.entity_id = entry.entity_id and s.timer_entry_id = entry.id and s.kind in ('work', 'private');

  with whole as (
    select tstzrange(date_trunc('minute', lower(hours)), upper(hours)) as hours
  ),
  minutes as materialized (
    -- The part of each minute in which the timer ran. For Private time also that in which it waited because of it.
    select m.minute_at, m.state, m.device_id, (
      select coalesce(sum(extract(epoch from upper(r) - lower(r))), 0) / 60
      from unnest(case m.state when 'private' then with_private else on_times end * tstzmultirange(tstzrange(m.minute_at, m.minute_at + interval '1 minute'))) r) as share
    from whole w, app.minutes_of(entry.entity_id, entry.person_id, null, w.hours) m
  ),
  used as (
    select a.kind, a.name, sum(a.seconds * m.share) as seconds, bool_or(coalesce(w.ownership = 'employee', false)) as is_work_account
    from whole, app.apps_of(entry.entity_id, entry.person_id, null, whole.hours) a
    join minutes m on m.minute_at = a.minute_at and m.share > 0
    left join lateral (
      select s.ownership from public.device_assignments s
      where s.entity_id = entry.entity_id and s.device_id = m.device_id and s.account_id is null and s.starts_at <= a.minute_at
      order by s.starts_at desc limit 1) w on true
    group by a.kind, a.name
  ),
  judged as (
    select u.*, case when app.is_expected(names, u.kind, u.name) then 'expected'
      when j.verdict = 'unproductive' then 'not_allowed'
      -- Neutral is also the word for what is on no list at all.
      when j.verdict = 'neutral' and not app.is_listed(entry.entity_id, entry.person_id, u.kind, u.name) then 'not_allowed'
      else 'allowed_not_expected' end as tier
    from used u
    join app.judge_names(entry.entity_id, app.teams_of(entry.entity_id, entry.person_id),
      (select array_agg(k.kind order by k.kind, k.name) from used k), (select array_agg(k.name order by k.kind, k.name) from used k)) j
      on j.kind = u.kind and j.name = u.name
  ),
  results as (
    select j.name, j.tier, max(j.seconds) as seconds, bool_or(j.is_work_account) as is_work_account from judged j
    where j.seconds > 60 * case j.tier when 'not_allowed' then limits.short_minutes else limits.long_minutes end
    group by j.name, j.tier
    union all
    select 'Private time', 'private', sum(m.share) * 60, false from minutes m where m.state = 'private' having round(sum(m.share) * 60) > 0
  )
  select coalesce(jsonb_agg(jsonb_build_object('name', r.name, 'tier', r.tier, 'minutes', ceil(round(r.seconds) / 60),
    'is_work_account', r.is_work_account)), '[]') into found_now from results r;

  -- What was found before the check was switched off and on again stays. This look doesn't reach that far back.
  delete from public.task_checks c
    where c.entity_id = entry.entity_id and c.timer_entry_id = entry.id and c.state in ('open', 'fine') and begins = entry.started_at
      and not exists (select from jsonb_to_recordset(found_now) f (name text, tier text)
        where f.name = c.app_or_site and f.tier = c.tier);
  insert into public.task_checks (entity_id, timer_entry_id, task_id, person_id, day, app_or_site, minutes, tier, state, is_work_account)
    select entry.entity_id, entry.id, entry.task_id, entry.person_id, app.day_of(entry.person_id, null, entry.started_at), f.name,
      f.minutes, f.tier, case when f.tier in ('expected', 'private') then 'fine' else 'open' end, f.is_work_account
    from jsonb_to_recordset(found_now) f (name text, tier text, minutes int, is_work_account boolean)
    where not exists (select from public.task_checks c
      where c.entity_id = entry.entity_id and c.timer_entry_id = entry.id and c.app_or_site = f.name
        and c.state in ('accepted_once', 'added_to_list'))
    on conflict (entity_id, timer_entry_id, tier, app_or_site) do update
      set minutes = case when begins = entry.started_at then excluded.minutes else greatest(task_checks.minutes, excluded.minutes) end,
        is_work_account = excluded.is_work_account
      where task_checks.state in ('open', 'fine');
end $function$;

create or replace function app.choose_first_devices(rollout public.program_rollouts)
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  with online as (
    select p.id, exists (select from app.rollout_devices c where c.rollout_id = rollout.id and c.device_id = p.id) as chosen,
      app.version_parts(p.program_version) < app.version_parts(rollout.version) as older
    from public.devices p join public.entities e on e.id = p.entity_id
    where p.last_seen_at > now() - interval '1 day' and p.removed_at is null and e.status <> 'cancelled'
  )
  insert into app.rollout_devices (rollout_id, device_id)
  select rollout.id, o.id from online o where o.older and not o.chosen
  order by md5(rollout.version || o.id)
  limit greatest(0, (select ceil(count(*) * 0.05) from online)
    - (select count(*) from app.rollout_devices c where c.rollout_id = rollout.id));
$function$;

create or replace function app.clean_since(rollout public.program_rollouts)
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select case when min(c.arrived_at) is not null then greatest(min(c.arrived_at), rollout.clean_from) end
  from app.rollout_devices c where c.rollout_id = rollout.id;
$function$;

create function app.clip_of_rule(device public.devices, fired public.rule_fires, recording uuid, from_at timestamp with time zone, seconds integer, screen_no integer)
 RETURNS public.recordings
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  rule constant public.rules := (select r from public.rules r where r.id = fired.rule_id);
  heard_at constant timestamptz := case when fired.for_device then fired.created_at + interval '10 minutes' else fired.fired_at end;
  -- A word was on the screen for a while before it was read there.
  before constant int := case when rule.type = 'word' then 30 else 0 end;
  clip public.recordings;
begin
  if fired.id is null or fired.clip_id is not null or not coalesce(screen_no between 1 and 16 and seconds > 0
      and from_at >= fired.fired_at - (before + 60) * interval '1 second' and from_at <= heard_at + interval '2 minutes'
      and (rule.changed_at > case when fired.for_device then fired.created_at else fired.fired_at end or seconds <= (rule.actions ->> 'rec')::int * 60 + before + 10) and seconds <= 640, false) then
    raise exception 'invalid';
  end if;
  insert into public.recordings (id, entity_id, sequence, device_id, person_id, location_id, area_id, screen_no, asked_at, told_at, wanted_seconds, told_seconds,
      reason, rule_id)
    values (recording, device.entity_id, app.next_number(device.entity_id, 'recording'), device.id, fired.person_id, fired.location_id, fired.area_id, screen_no,
      -- Half a minute before counts as part of it.
      least(fired.fired_at, from_at), least(now(), from_at), least(seconds, 600), seconds, 'rule', rule.id)
    returning * into clip;
  update public.rule_fires f set clip_id = clip.id where f.id = fired.id;
  return clip;
end $function$;
revoke all on function app.clip_of_rule(public.devices, public.rule_fires, uuid, timestamp with time zone, integer, integer) from public, anon, authenticated, service_role;

create function app.commands_for(device public.devices)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  -- First, because it locks a live view before its recording, as everything else does.
  live constant jsonb := app.live_commands(device);
begin
  return app.update_command(device) || app.record_commands(device) || live || app.uninstall_command(device) || app.alert_commands(device) || app.rule_commands(device);
end $function$;
revoke all on function app.commands_for(public.devices) from public, anon, authenticated, service_role;

create or replace function app.connection_state(n public.network_events, seen timestamp with time zone, removed timestamp with time zone)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select case when n.ended_at is not null then 'ended'
    when exists (select from public.network_events l where l.entity_id = n.entity_id and l.device_id = n.device_id and l.kind = n.kind
      and l.started_at > n.started_at) then 'lost'
    when removed is null and seen > now() - interval '2 minutes' then 'on' else 'offline' end;
$function$;

create or replace function app.connections(customer uuid, ids uuid[])
 RETURNS TABLE(id uuid, facts jsonb)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select n.id, jsonb_build_object('id', n.id, 'device', p.number, 'device_name', p.windows_name, 'use', w.device_use, 'ownership', w.ownership,
    'form', h.form, 'make', h.make, 'model', h.model, 'location', l.name, 'area', a.name, 'person', app.full_name(u),
    'kind', n.kind, 'name', n.name, 'at', n.started_at, 'to', n.ended_at, 'state', s.state,
    -- Until when it is counted while it has no end.
    'until', case s.state when 'ended' then n.ended_at when 'on' then now() when 'offline' then greatest(n.started_at, p.last_seen_at) end,
    'time_zone', l.time_zone)
  from public.network_events n join public.devices p on p.id = n.device_id join public.locations l on l.id = n.location_id
  join public.areas a on a.id = n.area_id left join public.users u on u.id = n.person_id
  cross join lateral (select app.connection_state(n, p.last_seen_at, p.removed_at) as state) s
  -- What the device was used as then.
  left join lateral (select w.device_use, w.ownership from public.device_assignments w where w.device_id = p.id and w.entity_id = customer
    and w.account_id is null and w.starts_at <= n.started_at and coalesce(w.ends_at > n.started_at, true) limit 1) w on true
  left join lateral (select h.form, h.make, h.model from public.device_hardware h where h.entity_id = customer and h.device_id = p.id
    order by h.seen_from desc, h.id limit 1) h on true
  where n.entity_id = customer and n.id = any (ids);
$function$;

create or replace function app.count_rollout(rollout public.program_rollouts)
 RETURNS app.rollout_count
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select (count(*), count(c.arrived_at), count(*) filter (where app.went_silent(c.given_at, p.last_seen_at) or exists (
    select from public.device_events v where v.entity_id = p.entity_id and v.device_id = p.id and v.kind = 'tamper'
      and v.happened_at >= greatest(c.given_at, rollout.clean_from))))::app.rollout_count
  from app.rollout_devices c join public.devices p on p.id = c.device_id
  where c.rollout_id = rollout.id and c.given_at is not null;
$function$;

create function app.covers(rule public.rules, device public.devices, person uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select exists (select from app.rules_about(device, person, rule.id)); $function$;
revoke all on function app.covers(public.rules, public.devices, uuid) from public, anon, authenticated, service_role;

create function app.credit(device uuid, print text, at timestamp with time zone)
 RETURNS TABLE(person_id uuid, location_id uuid, area_id uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select who.person_id, w.location_id, w.area_id
  from public.device_assignments w
  left join public.device_accounts a on a.device_id = device and a.fingerprint = print
  left join public.device_assignments m on m.device_id = device and m.account_id = a.id and w.device_use = 'multi_user'
    and m.starts_at <= at and coalesce(m.ends_at > at, true)
  cross join lateral (select coalesce(w.person_id, m.person_id) as person_id) who
  left join public.users u on u.id = who.person_id
  where w.device_id = device and w.account_id is null and w.starts_at <= at and coalesce(w.ends_at > at, true)
    and (w.ownership = 'company'
      or (coalesce(a.is_work_account, false) and (w.device_use <> 'multi_user' or m.person_id is not null)))
    and coalesce(u.is_monitored, true)
    and not exists (select from public.entities e where e.id = w.entity_id and e.locked_at + interval '15 days' <= at);
$function$;
revoke all on function app.credit(uuid, text, timestamp with time zone) from public, anon, authenticated, service_role;

create function app.day_known(customer uuid, person uuid, device uuid, day date)
 RETURNS public.daily_summaries
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select d from public.daily_summaries d
  where person is not null and d.entity_id = customer and d.person_id = person and d.day = day_known.day and d.day_from is not null
  union all
  select d from public.daily_summaries d
  where person is null and d.entity_id = customer and d.device_id = device and d.day = day_known.day and d.day_from is not null;
$function$;
revoke all on function app.day_known(uuid, uuid, uuid, date) from public, anon, authenticated, service_role;

create function app.day_of(person uuid, device uuid, at timestamp with time zone)
 RETURNS date
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  by_clock constant date := (at at time zone coalesce(app.zone_of(person, device), 'Asia/Kolkata'))::date;
begin
  if at <@ app.hours_of(person, device, by_clock) then
    return by_clock;
  elsif at <@ app.hours_of(person, device, by_clock - 1) then
    return by_clock - 1;
  elsif at <@ app.hours_of(person, device, by_clock + 1) then
    return by_clock + 1;
  end if;
  return by_clock;
end $function$;
revoke all on function app.day_of(uuid, uuid, timestamp with time zone) from public, anon, authenticated, service_role;

create function app.day_over(customer uuid, person uuid, device uuid, day date)
 RETURNS public.daily_summaries
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select k from app.day_known(customer, person, device, day) k where k.day_to <= now();
$function$;
revoke all on function app.day_over(uuid, uuid, uuid, date) from public, anon, authenticated, service_role;

create or replace function app.default_in_words(box text, value text)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case box
    when 'idle_after' then jsonb_build_object('Idle after', value || ' min')
    when 'discard_idle' then jsonb_build_object('Discard idle time', case value when 'true' then 'On' else 'Off' end)
    when 'rounding' then jsonb_build_object('Time-clock rounding', case value when '0' then 'Off' else value || ' min' end)
    when 'reporting_chain' then jsonb_build_object('Manager sees', case value when 'whole' then 'Whole chain' else 'Direct reportees' end)
    when 'private_limit' then jsonb_build_object('Private time daily limit', value || ' min')
    when 'timer_pause' then jsonb_build_object('Pause task timers when the device is idle', case value when 'true' then 'On' else 'Off' end)
    when 'timer_safety' then jsonb_build_object('Safety stop', value || case value when '1' then ' hour' else ' hours' end)
    when 'check_on' then jsonb_build_object('Task-vs-activity check', case value when 'true' then 'On' else 'Off' end)
    when 'check_long' then jsonb_build_object('Long limit', value || ' min')
    when 'check_short' then jsonb_build_object('Short limit', value || ' min')
    when 'self_report' then jsonb_build_object('Daily self-report', case value when 'true' then 'On' else 'Off' end)
    when 'day_report' then jsonb_build_object('End-of-day report', case value when 'true' then 'On' else 'Off' end)
  end;
$function$;

create or replace function app.default_modules(box text)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case
    when box in ('idle_after', 'discard_idle', 'rounding', 'private_limit') then '{monitoring}'::text[]
    when box in ('timer_safety', 'self_report', 'day_report') then '{work}'
    -- A timer that waits while the device is idle, and the check of tasks against activity.
    when box in ('timer_pause', 'check_on', 'check_long', 'check_short') then '{monitoring,work}'
    else '{}' end;
$function$;

create or replace function app.delete_customer_data(customer uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  sign_ins constant uuid[] := array(select l.auth_user_id from public.user_logins l where l.entity_id = customer and l.auth_user_id is not null);
  one text;
  gone bigint;
  moved boolean := true;
  held text;
begin
  -- Nobody can bring it back while its data goes. One that came back just before keeps everything.
  perform from public.entities e where e.id = customer for update;
  if not app.is_to_be_deleted(customer) then
    return;
  end if;
  insert into app.old_files (path, delete_after)
    select f.path, now() from (
      select t.path from public.task_files t where t.entity_id = customer
      union select j.file_path from public.export_jobs j where j.entity_id = customer
      union select p.path from app.export_parts p join public.export_jobs j on j.id = p.job_id where j.entity_id = customer
      union select unnest(array[u.file_path, u.thumb_path]) from app.uploads u join public.devices p on p.id = u.device_id where p.entity_id = customer
      union select unnest(array[b.file_path, b.thumb_path]) from app.blurs b where b.entity_id = customer
      union select l.file_path from app.live_pictures l join public.live_view_sessions v on v.id = l.session_id where v.entity_id = customer) f
    where f.path is not null on conflict do nothing;
  -- Tables hold on to each other, so round after round, until a round finds nothing.
  while moved loop
    moved := false;
    held := null;
    for one in
      select a.attrelid::regclass::text from pg_catalog.pg_attribute a join pg_catalog.pg_class c on c.oid = a.attrelid
      where a.attname = 'entity_id' and not a.attisdropped and c.relkind in ('r', 'p') and not c.relispartition
        and c.relnamespace in ('public'::regnamespace, 'app'::regnamespace)
        and c.oid not in ('public.audit_log'::regclass, 'public.platform_audit'::regclass, 'public.payments'::regclass,
          'public.subscriptions'::regclass, 'app.retention_due'::regclass)
      order by 1
    loop
      begin
        execute format('delete from %s where entity_id = $1', one) using customer;
        get diagnostics gone = row_count;
        moved := moved or gone > 0;
      exception when foreign_key_violation then
        held := one;
      end;
    end loop;
  end loop;
  if held is not null then
    raise exception 'Something still holds on to %', held;
  end if;
  delete from auth.users u where u.id = any (sign_ins);
  update public.entities e set data_deleted_at = now() where e.id = customer;
  perform app.write_system_audits('Customer data deleted', '90 days after the customer left', customer);
end $function$;

create function app.drop_private_between(device public.devices, times tstzmultirange)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  since constant timestamptz := lower(times);
  until constant timestamptz := upper(times);
  log record;
  tries timestamptz[];
begin
  if times is null or isempty(times) then
    return;
  end if;
  for log in select * from (values ('print_jobs', 'printed_at'), ('usb_events', 'happened_at'), ('scan_events', 'happened_at'),
      ('clipboard_events', 'happened_at'), ('network_events', 'started_at'), ('idle_answers', 'started_at')) v (name, moment) loop
    execute format('delete from public.%1$I e where e.entity_id = $1 and e.device_id = $2 and e.%2$I >= $3 and e.%2$I < $4 and e.%2$I <@ $5',
      log.name, log.moment) using device.entity_id, device.id, since, until, times;
  end loop;
  delete from public.anomaly_flags f where f.entity_id = device.entity_id and f.device_id = device.id and f.kind = 'steady_input'
    and f.started_at < until and f.ended_at > since and tstzrange(f.started_at, f.ended_at) && times;
  -- That someone was in Private time for long is itself no secret, and says nothing of what they did.
  perform app.forget_fires(array(select f.id from public.rule_fires f join public.rules r on r.id = f.rule_id
    where f.entity_id = device.entity_id and f.device_id = device.id and f.fired_at >= since and f.fired_at < until and f.fired_at <@ times
      and r.type in ('web', 'word', 'idle', 'hours', 'usb', 'signin', 'clip')));
  update public.network_events e set ended_at = greatest(e.started_at, app.outside_private(device, e.ended_at))
    where e.entity_id = device.entity_id and e.device_id = device.id and e.ended_at >= since and e.ended_at < until and e.ended_at <@ times;

  with gone as (
    delete from public.failed_signins e where e.entity_id = device.entity_id and e.device_id = device.id
      and e.happened_at >= since and e.happened_at < until and e.happened_at <@ times returning e.happened_at)
  select array_agg(g.happened_at) into tries from gone g;
  if tries is not null then
    delete from public.alerts a where a.entity_id = device.entity_id and a.device_id = device.id and a.type = 'failed_signins'
      and a.state = 'new' and a.notes = '[]' and (a.fired_at <@ times or (select count(*) from public.failed_signins f where f.entity_id = device.entity_id and f.device_id = device.id
          and f.happened_at between a.fired_at - interval '10 minutes' and a.fired_at) < (app.alert_rule(device.entity_id, 'failed_signins')).limit_value)
      and exists (select from unnest(tries) t where a.fired_at between t - interval '10 minutes' and t + interval '10 minutes');
    perform app.note_failed_signin(device, f.happened_at) from (
      select distinct e.happened_at from public.failed_signins e
      where e.entity_id = device.entity_id and e.device_id = device.id
        and exists (select from unnest(tries) t where e.happened_at between t - interval '20 minutes' and t + interval '10 minutes')
      order by e.happened_at) f;
  end if;
end $function$;
revoke all on function app.drop_private_between(public.devices, tstzmultirange) from public, anon, authenticated, service_role;

create function app.drop_private_logs(device public.devices, private_at timestamp with time zone[])
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select app.drop_private_between(device, (select range_agg(tstzrange(p.at, p.at + interval '1 minute')) from unnest(private_at) p (at)));
$function$;
revoke all on function app.drop_private_logs(public.devices, timestamp with time zone[]) from public, anon, authenticated, service_role;

create or replace function app.drop_private_media()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  with shots as (
    delete from public.screenshots s where s.entity_id = new.entity_id and s.device_id = new.device_id
      and s.taken_at >= new.started_at and s.taken_at < new.ended_at returning s.file_path, s.thumb_path),
  clips as (
    select r.id, r.file_path from public.recordings r where r.entity_id = new.entity_id and r.device_id = new.device_id and r.state = 'saved'
      and r.asked_at > new.started_at - interval '1 day' and r.started_at < new.ended_at
      and r.started_at + r.seconds * interval '1 second' > new.started_at for update),
  failed as (
    update public.recordings r set state = 'failed', file_path = null, started_at = null, seconds = null, bytes = null
      from clips c where r.id = c.id)
  insert into app.old_files (path, delete_after)
    select f.path, now() + interval '10 minutes' from (
      select unnest(array[s.file_path, s.thumb_path]) as path from shots s union all select c.file_path from clips c) f
    where f.path is not null on conflict do nothing;
  return null;
end $function$;

create function app.drop_spoiled(device public.devices, minutes jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  private_at timestamptz[];
  first_at timestamptz;
  last_at timestamptz;
begin
  with sent as (
    select date_trunc('minute', app.moment(m, 'at')) as at, coalesce(m ->> 'state' = 'private', false) as is_private
    from jsonb_array_elements(minutes) m)
  insert into app.refused_minutes as r (device_id, minute_at, is_private)
    select device.id, s.at, bool_or(s.is_private) from sent s
    where s.at <= now() and s.at > now() - interval '10 days' and not exists (
      select from public.activity_minutes a where a.entity_id = device.entity_id and a.device_id = device.id and a.minute_at = s.at)
    group by s.at
    on conflict (device_id, minute_at) do update set is_private = true where excluded.is_private and not r.is_private;

  select array_agg(t.at) filter (where m ->> 'state' = 'private' and app.is_private(device.id, device.entity_id, t.at)),
      min(t.at), max(t.at)
    into private_at, first_at, last_at
  from jsonb_array_elements(minutes) m cross join lateral (select date_trunc('minute', app.moment(m, 'at')) as at) t
  where t.at <= now() and t.at > now() - interval '10 days';

  perform app.drop_private_logs(device, private_at);
  with shots as (
    delete from public.screenshots s using unnest(private_at) as p (at)
      where s.entity_id = device.entity_id and s.device_id = device.id and s.taken_at >= p.at and s.taken_at < p.at + interval '1 minute'
      returning s.file_path, s.thumb_path),
  clips as (
    select r.id, r.file_path from public.recordings r
      where r.entity_id = device.entity_id and r.device_id = device.id and r.state = 'saved' and r.asked_at > first_at - interval '1 hour'
        and r.started_at < last_at + interval '1 minute' and app.is_spoiled(r, r.started_at, r.seconds)
      for update),
  failed as (
    update public.recordings r set state = 'failed', file_path = null, started_at = null, seconds = null, bytes = null
      from clips c where r.id = c.id)
  insert into app.old_files (path, delete_after)
    select f.path, now() + interval '10 minutes' from (
      select unnest(array[s.file_path, s.thumb_path]) as path from shots s union all select c.file_path from clips c) f
    on conflict do nothing;
end $function$;
revoke all on function app.drop_spoiled(public.devices, jsonb) from public, anon, authenticated, service_role;

create function app.end_assignment(device uuid, account uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  delete from public.device_assignments a
    where a.device_id = device and a.account_id is not distinct from account and a.ends_at is null and a.starts_at >= now();
  update public.device_assignments a set ends_at = now()
    where a.device_id = device and a.account_id is not distinct from account and a.ends_at is null;
end $function$;
revoke all on function app.end_assignment(uuid, uuid) from public, anon, authenticated, service_role;

create or replace function app.end_live(session uuid, why text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
  -- The device's links to these places work for 5 minutes more.
  insert into app.old_files (path, delete_after)
    select p.file_path, now() + interval '10 minutes' from app.live_pictures p where p.session_id = live.id on conflict do nothing;
  delete from app.live_links l where l.session_id = live.id;
  perform app.write_audit(live.entity_id, live.viewer_id, 'Live view', 'device', live.device_id, null, null,
    format('Stopped watching %s after %s', (select p.number from public.devices p where p.id = live.device_id),
      (select to_char(floor(t / 60), 'FM99900') || to_char(t % 60, '":"FM00') from floor(extract(epoch from live.ended_at - live.started_at)) t)));
  -- A viewer has one view at a time.
  perform app.stop_asking(a.recording_id, live.viewer_id) from app.recording_askers a
    join public.recordings r on r.id = a.recording_id
    where a.user_id = live.viewer_id and r.entity_id = live.entity_id and r.device_id = live.device_id and r.state = 'asked';
end $function$;

create or replace function app.end_wake_channel()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  delete from app.wake_channels w where w.device_id = new.device_id;
  return null;
end $function$;

create or replace function app.export_list(list text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case list
    when 'people' then $q$ select u.created_at as at, u.id, jsonb_build_array(u.user_number, u.first_name, u.last_name, u.employee_id, u.title,
        l.username, l.email, u.mobile, r.name, h.name, a.name, app.full_name(m), u.status) as cells
      from public.users u join public.roles r on r.id = u.role_id left join public.locations h on h.id = u.home_location_id
        left join public.areas a on a.id = u.area_id left join public.user_logins l on l.user_id = u.id
        left join public.users m on m.id = u.reporting_manager_id where u.entity_id = $1 $q$
    when 'places' then $q$ select a.created_at as at, a.id, jsonb_build_array(l.name, a.name, l.city, l.address, l.phone, l.time_zone, a.is_active) as cells
      from public.areas a join public.locations l on l.id = a.location_id where a.entity_id = $1 $q$
    when 'clients' then $q$ select c.created_at as at, c.id, jsonb_build_array(c.code, c.name, c.country, c.city, c.currency, c.payment_terms, c.tax_id,
        c.contact_name, c.phone, c.email, c.archived_at is not null) as cells from public.clients c where c.entity_id = $1 $q$
    when 'projects' then $q$ select p.created_at as at, p.id, jsonb_build_array(p.code, p.name, b.code, c.name, t.name, app.full_name(o), p.status, p.start_on, p.due_on,
        p.is_billable, p.archived_at is not null) as cells
      from public.projects p left join public.projects b on b.id = p.parent_id left join public.clients c on c.id = p.client_id
        left join public.teams t on t.id = p.team_id left join public.users o on o.id = p.owner_id where p.entity_id = $1 $q$
    when 'tasks' then $q$ select t.created_at as at, t.id, jsonb_build_array(t.code, t.title, p.code, b.code, t.description, t.status, t.priority, app.full_name(a), app.full_name(c),
        t.start_on, t.due_on, t.estimate_min, t.is_billable, to_char(t.completed_at at time zone $5, 'YYYY-MM-DD HH24:MI'), t.archived_at is not null) as cells
      from public.tasks t left join public.projects p on p.id = t.project_id left join public.tasks b on b.id = t.parent_id
        left join public.users a on a.id = t.assignee_id left join public.users c on c.id = t.created_by where t.entity_id = $1 $q$
    when 'comments' then $q$ select c.created_at as at, c.id, jsonb_build_array(to_char(c.created_at at time zone $5, 'YYYY-MM-DD HH24:MI'), t.code, app.full_name(u), c.words) as cells
      from public.task_comments c join public.tasks t on t.id = c.task_id left join public.users u on u.id = c.author_id where c.entity_id = $1 $q$
    when 'timers' then $q$ select e.started_at as at, e.id, jsonb_build_array(app.full_name(u), t.code, to_char(e.started_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'),
        to_char(e.ended_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), e.stop_reason, e.edit_reason) as cells
      from public.timer_entries e join public.tasks t on t.id = e.task_id join public.users u on u.id = e.person_id where e.entity_id = $1 $q$
    when 'self_reports' then $q$ select r.created_at as at, r.id, jsonb_build_array(r.day, app.full_name(u), r.finished, r.blocked, r.plan) as cells
      from public.self_reports r join public.users u on u.id = r.person_id where r.entity_id = $1 $q$
    when 'rates' then $q$ select r.created_at as at, r.id, jsonb_build_array(r.level, app.full_name(u), r.job_title, p.code, c.name, r.amount, r.currency, r.starts_on) as cells
      from public.rates r left join public.users u on u.id = r.person_id left join public.projects p on p.id = r.project_id
        left join public.clients c on c.id = r.client_id where r.entity_id = $1 $q$
    when 'timesheets' then $q$ select s.created_at as at, s.id, jsonb_build_array(app.full_name(u), s.week_start, s.state,
        to_char(s.submitted_at at time zone $5, 'YYYY-MM-DD HH24:MI'), app.full_name(a), to_char(s.decided_at at time zone $5, 'YYYY-MM-DD HH24:MI'), s.note) as cells
      from public.timesheets s join public.users u on u.id = s.person_id left join public.users a on a.id = s.approver_id where s.entity_id = $1 $q$
    when 'timesheet_days' then $q$ select s.created_at as at, l.id, jsonb_build_array(app.full_name(u), l.day, l.words, l.activity_min, l.task_min, l.typed_min,
        l.typed_as, l.confirmed_min) as cells
      from public.timesheet_lines l join public.timesheets s on s.id = l.timesheet_id join public.users u on u.id = s.person_id where l.entity_id = $1 $q$
    when 'checks' then $q$ select c.created_at as at, c.id, jsonb_build_array(c.day, app.full_name(u), t.code, c.app_or_site, c.minutes, c.tier, c.state, app.full_name(b)) as cells
      from public.task_checks c join public.tasks t on t.id = c.task_id join public.users u on u.id = c.person_id left join public.users b on b.id = c.decided_by
      -- Nobody sees a flag about themselves, whatever their role.
      where c.entity_id = $1 and c.person_id <> $6 $q$
    when 'budgets' then $q$ select b.created_at as at, b.id, jsonb_build_array(p.code, p.name, round(b.minutes / 60.0, 2), b.amount, c.currency) as cells
      from public.budgets b join public.projects p on p.id = b.project_id left join public.clients c on c.id = p.client_id where b.entity_id = $1 $q$
    when 'fields' then $q$ select t.created_at as at, md5(v.task_id::text || v.field_id)::uuid as id, jsonb_build_array(t.code, f.name, v.value) as cells
      from public.custom_values v join public.tasks t on t.id = v.task_id join public.custom_fields f on f.id = v.field_id where v.entity_id = $1 $q$
    when 'history' then $q$ select h.created_at as at, h.id, jsonb_build_array(to_char(h.created_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), t.code, h.actor_name, h.field, h.was, h.now_is) as cells
      from public.task_history h join public.tasks t on t.id = h.task_id where h.entity_id = $1 $q$
    when 'disputes' then $q$ select d.created_at as at, d.id, jsonb_build_array(d.number, to_char(d.created_at at time zone $5, 'YYYY-MM-DD HH24:MI'), app.full_name(u), a.type, a.day, d.comment,
        d.state, app.full_name(b), to_char(d.decided_at at time zone $5, 'YYYY-MM-DD HH24:MI')) as cells
      from public.alert_disputes d join public.alerts a on a.id = d.alert_id left join public.users u on u.id = a.person_id left join public.users b on b.id = d.decided_by
      where d.entity_id = $1 $q$
    when 'checklists' then $q$ select c.created_at as at, c.id, jsonb_build_array(t.code, c.words, c.is_done) as cells
      from public.checklists c join public.tasks t on t.id = c.task_id where c.entity_id = $1 $q$
    when 'teams' then $q$ select t.created_at as at, md5(t.id::text || coalesce(m.user_id::text, ''))::uuid as id, jsonb_build_array(t.name, t.about, app.full_name(l), app.full_name(u)) as cells
      from public.teams t left join public.users l on l.id = t.manager_id left join public.team_members m on m.team_id = t.id
        left join public.users u on u.id = m.user_id where t.entity_id = $1 $q$
    when 'rules' then $q$ select r.created_at as at, r.id, jsonb_build_array(r.number, r.name, r.type, r.trigger::text, r.actions::text, r.is_on,
        to_char(r.created_at at time zone $5, 'YYYY-MM-DD HH24:MI'), to_char(r.deleted_at at time zone $5, 'YYYY-MM-DD HH24:MI')) as cells
      from public.rules r where r.entity_id = $1 $q$
    when 'notices' then $q$ select n.confirmed_at as at, n.id, jsonb_build_array(to_char(n.confirmed_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), p.number, app.full_name(u), n.account_name, n.notice_version) as cells
      from public.notice_confirmations n join public.devices p on p.id = n.device_id left join public.users u on u.id = n.person_id where n.entity_id = $1 $q$
    when 'live_views' then $q$ select v.started_at as at, v.id, jsonb_build_array(to_char(v.started_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'),
        to_char(v.ended_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), app.full_name(w), p.number, app.full_name(u), v.kind, v.sound) as cells
      from public.live_view_sessions v join public.devices p on p.id = v.device_id left join public.users w on w.id = v.viewer_id
        left join public.users u on u.id = v.person_id where v.entity_id = $1 $q$
    -- As on the page of patterns: not those of an allowed app, and nobody reads what was noticed about themselves.
    when 'patterns' then $q$ select f.started_at as at, f.id, jsonb_build_array(f.day, app.full_name(u), p.number, f.kind,
        to_char(f.started_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), to_char(f.ended_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), f.app, f.detail::text) as cells
      from public.anomaly_flags f join public.users u on u.id = f.person_id left join public.devices p on p.id = f.device_id
      where f.entity_id = $1 and f.person_id <> $6 and not app.is_allowed_input(f) and f.day > (app.kept_from('activity', $1) at time zone $5)::date $q$
    when 'clipboard' then $q$ select e.happened_at as at, e.id, jsonb_build_array(to_char(e.happened_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), app.full_name(u), p.number, e.copied_text) as cells
      from public.clipboard_events e join public.devices p on p.id = e.device_id left join public.users u on u.id = e.person_id
      where e.entity_id = $1 and e.happened_at > app.kept_from('clipboard', $1) $q$
    when 'network' then $q$ select e.started_at as at, e.id, jsonb_build_array(to_char(e.started_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'),
        to_char(e.ended_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), app.full_name(u), p.number, e.kind, e.name) as cells
      from public.network_events e join public.devices p on p.id = e.device_id left join public.users u on u.id = e.person_id
      where e.entity_id = $1 and e.started_at > app.kept_from('log', $1) $q$
    when 'signins' then $q$ select e.happened_at as at, e.id, jsonb_build_array(to_char(e.happened_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), p.number, e.account_name, app.full_name(u)) as cells
      from public.failed_signins e join public.devices p on p.id = e.device_id left join public.users u on u.id = e.person_id
      where e.entity_id = $1 and e.happened_at > app.kept_from('log', $1) $q$
    when 'places_seen' then $q$ select e.happened_at as at, e.id, jsonb_build_array(to_char(e.happened_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), p.number, app.full_name(u), e.place) as cells
      from public.location_snapshots e join public.devices p on p.id = e.device_id left join public.users u on u.id = e.person_id
      where e.entity_id = $1 and e.happened_at > app.kept_from('log', $1) $q$
    when 'ai_activity' then $q$ select e.created_at as at, e.id, jsonb_build_array(to_char(e.created_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), app.full_name(u), e.app_name, e.tool, e.kind, e.about, e.result) as cells
      from public.ai_activity e join public.users u on u.id = e.person_id where e.entity_id = $1 $q$
    when 'audit' then $q$ select e.created_at as at, e.id, jsonb_build_array(to_char(e.created_at at time zone $5, 'YYYY-MM-DD HH24:MI:SS'), e.actor_name, e.action, e.detail, e.before_after::text) as cells
      from public.audit_log e where e.entity_id = $1 $q$
  end;
$function$;

create or replace function app.find_machine(customer uuid, told text[], but_not uuid[], since timestamp with time zone, OUT sure uuid, OUT maybe uuid, OUT found integer)
 RETURNS record
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with alike as (
    select d.id, l.alike >= 2 and l.other = 0 as is_sure, exists (select from public.devices o where o.entity_id = customer
      and o.machine_id = d.id and o.removed_at is null and o.last_seen_at > since) as is_on
    from app.machines d cross join lateral app.parts_like(d.parts, told) l
    where d.entity_id = customer and d.parts && array_remove(told, null) and d.id <> all (array_remove(but_not, null)))
  select case when count(*) filter (where a.is_sure) = 1 and not bool_or(a.is_on) filter (where a.is_sure)
      then min(a.id::text) filter (where a.is_sure) end::uuid,
    case when count(*) = 1 and not bool_or(a.is_on) then min(a.id::text) end::uuid, count(*)
  from alike a;
$function$;

create function app.finish_uninstall(device public.devices, request uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  update public.uninstall_requests r set state = 'removed', removed_at = now()
    where r.entity_id = device.entity_id and r.device_id = device.id and r.id = request and r.state = 'approved';
  if not found then
    raise exception 'invalid';
  end if;
  update public.device_keys k set cancelled_at = now() where k.device_id = device.id and k.cancelled_at is null;
  perform app.retire_device(device);
  perform app.write_audit(device.entity_id, null, 'Uninstall', 'device', device.id, null, null,
    'DayDesk was removed from ' || device.number, 'system');
end $function$;
revoke all on function app.finish_uninstall(public.devices, uuid) from public, anon, authenticated, service_role;

create or replace function app.fire_day(rule public.rules, day public.daily_summaries, part text, at timestamp with time zone, facts jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  device public.devices;
  this constant text := concat_ws(' ', part, day.person_id, day.day);
begin
  if at < rule.active_since or exists (select from public.rule_fires f where f.rule_id = rule.id and f.once = this) then
    return;
  end if;
  select p.* into device from public.activity_minutes m join public.devices p on p.id = m.device_id
    where m.entity_id = day.entity_id and m.person_id = day.person_id and m.minute_at <= at and m.minute_at >= day.day_from
    order by m.minute_at desc limit 1;
  if device.id is not null and app.covers(rule, device, day.person_id) and app.rule_holds(rule, device.id, day.person_id, at, day.day) then
    perform app.fire_rule(rule, device, day.person_id, at, facts || jsonb_build_object('part', nullif(part, 'priv')), this);
  end if;
end $function$;

create function app.fire_for(device public.devices, fire uuid, person uuid, at timestamp with time zone)
 RETURNS public.rule_fires
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select f.* from public.rule_fires f
  cross join lateral (select case when f.for_device then f.created_at else f.fired_at end as since) s
  where f.entity_id = device.entity_id and f.device_id = device.id and f.sent_id = fire and f.person_id is not distinct from person
    and at >= s.since - interval '1 minute' and at < s.since + interval '45 minutes';
$function$;
revoke all on function app.fire_for(public.devices, uuid, uuid, timestamp with time zone) from public, anon, authenticated, service_role;

create function app.fire_rule(rule public.rules, device public.devices, person uuid, at timestamp with time zone, facts jsonb, once text DEFAULT NULL::text, sent uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  fire public.rule_fires;
  alert uuid;
  is_new boolean := false;
  open constant text := app.not_blocked(facts);
begin
  fire.id := gen_random_uuid();
  insert into public.rule_fires (id, entity_id, rule_id, device_id, sent_id, person_id, location_id, area_id, fired_at, for_device, once, what, place_wanted)
    select fire.id, rule.entity_id, rule.id, device.id, coalesce(sent, fire.id), person, device.location_id, device.area_id, at, sent is null, fire_rule.once, facts ->> 'what',
      rule.actions ? 'loc' and device.ownership = 'company' and coalesce(e.location_since <= at, false)
    from public.entities e where e.id = rule.entity_id on conflict do nothing returning * into fire;
  if fire.id is null then
    return;
  end if;
  update public.alerts a set count = a.count + 1 where a.id = (
      select b.id from public.alerts b where b.entity_id = rule.entity_id and b.rule_id = rule.id and b.device_id = device.id
        and b.person_id is not distinct from person and b.state <> 'resolved'
        -- A site that opened after all is news, also right after one that didn't.
        and app.not_blocked(b.detail) is not distinct from open
        and b.fired_at > at - interval '10 minutes' and b.fired_at < at + interval '10 minutes' order by b.fired_at desc limit 1)
    returning a.id into alert;
  if alert is null then
    is_new := true;
    -- What a rule watches for can be a private word, so only its name is said. A site can be named: it is no secret to whoever was on it.
    insert into public.alerts (entity_id, device_id, person_id, type, rule_id, fired_at, detail)
      values (rule.entity_id, device.id, person, 'rule', rule.id, at, jsonb_build_object('rule', rule.name, 'number', rule.number, 'rule_type', rule.type)
        || (rule.trigger - '{what,apps,kinds}'::text[]) || jsonb_strip_nulls(facts))
      returning id into alert;
  end if;
  if alert is null then
    -- Silenced for today.
    delete from public.rule_fires f where f.id = fire.id;
    return;
  end if;
  update public.rule_fires f set alert_id = alert, is_told = is_new
      and (open is not null or app.names_someone(rule) or rule.actions ?| '{push_employee,sms_manager}') where f.id = fire.id;
end $function$;
revoke all on function app.fire_rule(public.rules, public.devices, uuid, timestamp with time zone, jsonb, text, uuid) from public, anon, authenticated, service_role;

create function app.fire_rules(device public.devices, type text, at timestamp with time zone, facts jsonb DEFAULT '{}'::jsonb, kind text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  rule public.rules;
  who record;
begin
  select * into who from app.credit(device.id, app.account_in(device), at);
  -- Nobody is signed in to the work account of an employee's own device, and it is still their device.
  if who.location_id is null and device.ownership = 'employee' then
    who.person_id := device.person_id;
  elsif who.location_id is null then
    return;
  end if;
  for rule in select r.* from app.rules_over(device, who.person_id) r where r.type = fire_rules.type and r.active_since <= at
      and (kind is null or r.trigger -> 'kinds' ? kind) and app.rule_holds(r, device.id, who.person_id, at) loop
    perform app.fire_rule(rule, device, who.person_id, at, jsonb_build_object('part', kind) || facts);
  end loop;
end $function$;
revoke all on function app.fire_rules(public.devices, text, timestamp with time zone, jsonb, text) from public, anon, authenticated, service_role;

create function app.first_unlike(d public.daily_summaries, usual app.usual, most integer)
 RETURNS TABLE(until timestamp with time zone, device_id uuid, facts jsonb)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  third constant interval := (most / 3) * interval '1 minute';
  whole constant interval := (most - 1) * interval '1 minute';
  enough constant int := ceil(most / 9.0);
  nearly_all constant int := ceil(most / 3 * 0.8);
  typing constant numeric := usual.typing * 5;
  clicks constant numeric := usual.clicks;
begin
  if usual.typing is null and usual.clicks is null then
    return;
  end if;
  return query
    with m as (
      select a.device_id, a.minute_at, case when a.keys >= 10 then a.keys end as keys, case when a.mouse_active then a.clicks end as clicks
      from public.activity_minutes a where a.entity_id = d.entity_id and a.person_id = d.person_id
        and a.minute_at >= d.day_from and a.minute_at < d.day_to and a.state = 'active'
        and not exists (select from public.anomaly_flags f where f.entity_id = a.entity_id and f.device_id = a.device_id and f.kind = 'steady_input'
          and f.started_at < a.minute_at + interval '1 minute' and f.ended_at > a.minute_at)
    ),
    w as (
      select m.device_id, m.minute_at, min(m.minute_at) over every as since,
        sum(m.keys) over early as k1, count(m.keys) over early as n1, sum(m.keys) over middle as k2, count(m.keys) over middle as n2,
        sum(m.keys) over late as k3, count(m.keys) over late as n3,
        sum(m.clicks) over early as c1, count(m.clicks) over early as p1, sum(m.clicks) over middle as c2, count(m.clicks) over middle as p2,
        sum(m.clicks) over late as c3, count(m.clicks) over late as p3
      from m window every as (partition by m.device_id order by m.minute_at range between whole preceding and current row),
        early as (partition by m.device_id order by m.minute_at range between whole preceding and 2 * third preceding),
        middle as (partition by m.device_id order by m.minute_at range between 2 * third - interval '1 minute' preceding and third preceding),
        late as (partition by m.device_id order by m.minute_at range between third - interval '1 minute' preceding and current row)
    ),
    seen as (
      select w.*,
        least(w.n1, w.n2, w.n3) >= enough and w.k1 > 1.75 * typing * w.n1 and w.k2 > 1.75 * typing * w.n2 and w.k3 > 1.75 * typing * w.n3
          or least(w.n1, w.n2, w.n3) >= nearly_all and w.k1 < 0.5 * typing * w.n1 and w.k2 < 0.5 * typing * w.n2 and w.k3 < 0.5 * typing * w.n3
          as types,
        least(w.p1, w.p2, w.p3) >= enough and w.c1 > 1.75 * clicks * w.p1 and w.c2 > 1.75 * clicks * w.p2 and w.c3 > 1.75 * clicks * w.p3
          or least(w.p1, w.p2, w.p3) >= nearly_all and least(w.c1, w.c2, w.c3) > 0
            and w.c1 < 0.5 * clicks * w.p1 and w.c2 < 0.5 * clicks * w.p2 and w.c3 < 0.5 * clicks * w.p3 as clicked
      from w where w.since = w.minute_at - whole
    )
    select s.minute_at + interval '1 minute', s.device_id, jsonb_strip_nulls(jsonb_build_object(
        'typing', case when s.types then round((s.k1 + s.k2 + s.k3) / 5.0 / (s.n1 + s.n2 + s.n3)) end,
        'usual_typing', case when s.types then round(usual.typing) end,
        'clicks', case when s.clicked then round((s.c1 + s.c2 + s.c3)::numeric / (s.p1 + s.p2 + s.p3)) end,
        'usual_clicks', case when s.clicked then round(usual.clicks) end))
      from seen s where s.types or s.clicked order by s.minute_at limit 1;
end $function$;
revoke all on function app.first_unlike(public.daily_summaries, app.usual, integer) from public, anon, authenticated, service_role;

create function app.flag(d public.daily_summaries, kind text, mark text, device uuid, since timestamp with time zone, app text, facts jsonb)
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  insert into public.anomaly_flags as f (entity_id, person_id, device_id, kind, day, mark, started_at, app, detail)
    values (d.entity_id, d.person_id, device, flag.kind, d.day, flag.mark, since, flag.app, facts)
    on conflict (entity_id, person_id, day, kind, mark) do update
      set device_id = excluded.device_id, started_at = excluded.started_at, detail = excluded.detail
      where (f.device_id, f.started_at, f.detail) is distinct from (excluded.device_id, excluded.started_at, excluded.detail);
$function$;
revoke all on function app.flag(public.daily_summaries, text, text, uuid, timestamp with time zone, text, jsonb) from public, anon, authenticated, service_role;

create or replace function app.flag_day()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  -- Minutes that came later can hold keys, and then it was no jiggler.
  delete from public.anomaly_flags f where f.entity_id = new.entity_id and f.person_id = new.person_id and f.kind = 'steady_input'
    and f.day between new.day - 1 and new.day + 1 and f.started_at >= new.day_from and f.started_at < new.day_to and f.ended_at is not null
    and exists (select from public.activity_minutes m where m.entity_id = f.entity_id and m.device_id = f.device_id and m.minute_at >= f.started_at
      and m.minute_at + interval '1 minute' <= f.ended_at and m.keys > 0);
  perform app.note_other_user(new);
  -- The rest is about a whole day, so it waits until the day is closed.
  if new.state <> 'partial' then
    perform app.note_productivity(new);
    perform app.note_off_hours(new);
    perform app.note_apps(new);
    -- An earlier day that comes late changes what was so on the days after it.
    perform app.note_productivity(e) from public.daily_summaries e where e.entity_id = new.entity_id and e.person_id = new.person_id
      and e.day > new.day and e.day > current_date - 9 and e.state <> 'partial';
  end if;
  return null;
end $function$;

create or replace function app.forget_machine(machine uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  update app.machines d set parts = default where d.id = machine and cardinality(array_remove(d.parts, null)) > 0;
  update public.device_hardware h set form = null, uuid = null from public.devices p
    where p.machine_id = machine and h.entity_id = p.entity_id and h.device_id = p.id and num_nonnulls(h.form, h.uuid) > 0;
end $function$;

create function app.frame_of(customer uuid, person uuid, device uuid, day date, OUT hours tstzrange, OUT zone text, OUT teams uuid[])
 RETURNS record
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
begin
  select d.time_zone, d.team_ids into zone, teams from app.day_over(customer, person, device, day) d;
  hours := app.hours_of(person, device, day);
  if zone is null then
    zone := coalesce(app.zone_of(person, device), 'Asia/Kolkata');
    teams := app.teams_of(customer, person);
  end if;
end $function$;
revoke all on function app.frame_of(uuid, uuid, uuid, date) from public, anon, authenticated, service_role;

create or replace function app.gone_reports(customer uuid)
 RETURNS text[]
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select array(select r from unnest('{attendance,worked,productivity,apps,input,alerts,tasktime,recon,timesheets,estimates,budgets,targets,
    completion,prints,usb,live,private,devices}'::text[]) r where not app.has_bought(customer, variadic app.report_modules(r)));
$function$;

create or replace function app.guard_own_account()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if new.person_id = app.my_user_id()
    and exists (select from public.capture_settings s where s.entity_id = new.entity_id and s.device_id = new.device_id) then
    raise exception 'own_monitoring';
  end if;
  return new;
end $function$;

create or replace function app.guard_device_place()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if new.location_id is not null then
    perform app.need_open_location(new.entity_id, new.location_id);
  end if;
  return new;
end $function$;

create or replace function app.hold_for_machine(device_key text, hardware jsonb)
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select app.hold_seats(p.entity_id) from public.device_keys k join public.devices p on p.id = k.device_id
    left join app.machines d on d.id = p.machine_id
  where k.key_hash = app.fingerprint(device_key) and k.cancelled_at is null and jsonb_typeof(hardware) = 'object'
    and (d.id is null or p.ownership = 'company'
      and app.merged_parts(d.parts, app.machine_parts(p.entity_id, hardware -> 'identity')) is distinct from d.parts);
$function$;

create function app.hours_of(person uuid, device uuid, day date)
 RETURNS tstzrange
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  customer constant uuid := coalesce((select u.entity_id from public.users u where u.id = person),
    (select p.entity_id from public.devices p where p.id = device));
  zone constant text := coalesce(app.zone_of(person, device), 'Asia/Kolkata');
  known public.daily_summaries := app.day_known(customer, person, device, day);
  beside public.daily_summaries;
  starts interval;
  from_at timestamptz;
  to_at timestamptz;
begin
  if known.day_to <= now() then
    return tstzrange(known.day_from, known.day_to);
  end if;
  starts := app.day_starts(customer, app.teams_of(customer, person)) * interval '1 minute';
  from_at := (day + starts) at time zone zone;
  to_at := (day + 1 + starts) at time zone zone;
  if known.day_from is not null then
    from_at := known.day_from;
    to_at := greatest(to_at, known.day_to);
  else
    beside := app.day_known(customer, person, device, day - 1);
    if beside.day_to > now() then
      beside.day_to := greatest(beside.day_to, from_at);
    end if;
    if beside.day_to < to_at then
      from_at := beside.day_to;
    end if;
  end if;
  beside := app.day_known(customer, person, device, day + 1);
  if beside.day_from > from_at then
    to_at := beside.day_from;
  end if;
  return tstzrange(from_at, to_at);
end $function$;
revoke all on function app.hours_of(uuid, uuid, date) from public, anon, authenticated, service_role;

create or replace function app.idle_is_known(person uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select exists (select from public.users u where u.id = person and u.is_monitored)
    and exists (select from app.devices_of(person) p where p.last_seen_at is not null and app.may_record(p));
$function$;

create or replace function app.import_row(me public.users, kind text, cells jsonb, link_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  c constant jsonb := (select coalesce(jsonb_object_agg(k, trim(v)), '{}') from jsonb_each_text(cells) e (k, v));
  name constant text := coalesce(c ->> 'name', '');
  mode constant text := lower(coalesce(c ->> 'mode', ''));
  device_use constant text := case translate(lower(coalesce(c ->> 'use', '')), '- ', '__') when 'one_person' then 'personal' when 'several_people' then 'multi_user'
    else translate(lower(coalesce(c ->> 'use', '')), '- ', '__') end;
  owned_by text := lower(coalesce(c ->> 'ownership', ''));
  accounts text[];
  person uuid;
  device public.devices;
begin
  if kind = 'users' then
    perform app.need(name <> '', 'name');
    return public.user_create(jsonb_build_object('first_name', split_part(name, ' ', 1), 'last_name', trim(substr(name, char_length(split_part(name, ' ', 1)) + 1)),
      'username', c ->> 'username', 'email', c ->> 'email', 'employee_id', c ->> 'employee_id', 'title', c ->> 'title', 'mobile', c ->> 'mobile',
      'mode', mode, 'has_work_login', app.yes_or_no('work_login', coalesce(c ->> 'work_login', '')),
      'role_id', app.only_one('role', array(select r.id from public.roles r where r.entity_id = me.entity_id and lower(r.name) = lower(c ->> 'role') limit 2)),
      'area_id', app.area_named(me.entity_id, coalesce(c ->> 'location', ''), coalesce(c ->> 'area', '')),
      'manager_id', case when coalesce(c ->> 'manager', '') <> '' then app.person_named(me.entity_id, 'manager', c ->> 'manager') end,
      'team_ids', (select coalesce(jsonb_agg(app.only_one('teams', array(select t.id from public.teams t where t.entity_id = me.entity_id
          and lower(t.name) = lower(trim(n)) limit 2))), '[]')
        from regexp_split_to_table(coalesce(c ->> 'teams', ''), '[;,]') n where trim(n) <> '')), link_hash);
  elsif kind = 'devices' then
    perform app.need(name <> '', 'name');
    perform app.need(device_use in ('personal', 'multi_user', 'shared'), 'use');
    perform app.need(owned_by in ('', 'company', 'employee'), 'ownership');
    if coalesce(c ->> 'person', '') <> '' then
      person := app.person_named(me.entity_id, 'person', c ->> 'person');
    end if;
    perform app.need(person is not null or device_use <> 'personal', 'person');
    select p.* into device from public.devices p where p.id = app.only_one('name', array(select q.id from public.devices q
      where q.entity_id = me.entity_id and q.removed_at is null and (lower(q.number) in (lower(name), app.number_now(lower(name))) or lower(q.windows_name) = lower(name)) limit 2));
    -- An empty cell changes nothing: an employee's own device stays theirs, and its private accounts stay private.
    owned_by := coalesce(nullif(owned_by, ''), device.ownership, 'company');
    accounts := array(select trim(n) from regexp_split_to_table(coalesce(c ->> 'work_accounts', ''), '[;,]') n where trim(n) <> '');
    if cardinality(accounts) = 0 and owned_by = 'employee' then
      accounts := array(select a.name from public.device_accounts a where a.device_id = device.id and a.is_work_account);
    end if;
    perform public.device_assign(device.id, device_use, owned_by, person,
      case when device_use <> 'personal' then app.area_named(me.entity_id, coalesce(c ->> 'location', ''), coalesce(c ->> 'area', '')) end, accounts);
    return null;
  end if;
  if coalesce(c ->> 'assignee', '') <> '' then
    person := app.person_named(me.entity_id, 'assignee', c ->> 'assignee');
  end if;
  perform app.need(coalesce(c ->> 'estimate', '') ~ '^([0-9]{1,5}([.][0-9]{1,2})?)?$', 'estimate');
  return jsonb_build_object('code', public.task_save(gen_random_uuid(), jsonb_build_object('title', c ->> 'title', 'assignee_id', person,
    'due_on', nullif(c ->> 'due', ''), 'estimate_min', round(nullif(c ->> 'estimate', '')::numeric * 60)::int::text,
    'project_id', app.only_one('project', array(select p.id from public.projects p where p.entity_id = me.entity_id and p.archived_at is null
      and lower(p.code) = lower(c ->> 'project') and p.id in (select app.project_ids_seen_by(me.id))))), true));
end $function$;

create or replace function app.imports_of()
 RETURNS text[]
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select case when app.can('masters.manage') then array(select k.name from (values
    (1, 'users', true), (2, 'devices', app.can('devices.manage')), (3, 'tasks', app.can('work.manage') and (app.work_person(app.my_user_id())).id is not null),
    (4, 'apps', app.can('profiles.manage'))) k (place, name, opens) where k.opens order by k.place) else '{}' end;
$function$;

create or replace function app.is_checked(person public.users)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select person.is_monitored and person.task_check_on and app.has_bought(person.entity_id, 'monitoring', 'work')
    and (select e.task_check_on from public.entities e where e.id = person.entity_id)
    and exists (select from app.devices_of(person.id) p where p.device_use in ('personal', 'multi_user'));
$function$;

create function app.is_for_device(rule public.rules, device public.devices)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select case rule.type when 'web' then true when 'word' then true when 'idle' then true when 'hours' then true
    -- As with those logs: nothing about the whole of someone's own device.
    when 'usb' then device.ownership = 'company'
    when 'signin' then device.ownership = 'company' and device.device_use <> 'shared'
    when 'clip' then (select e.clipboard_since is not null from public.entities e where e.id = rule.entity_id)
    else false end;
$function$;
revoke all on function app.is_for_device(public.rules, public.devices) from public, anon, authenticated, service_role;

create function app.is_machine(device public.devices, machine uuid, actor uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  was constant text := (select string_agg(o.number, ', ' order by o.sequence) from public.devices o where o.entity_id = device.entity_id
    and o.machine_id = machine and o.id <> device.id);
  old public.devices;
begin
  -- An Admin has said that it is the same device, so its new parts count, whatever they were.
  update app.machines d set parts = array(select coalesce(p.told, p.kept) from unnest(n.parts, d.parts) with ordinality p (told, kept, place)
      order by p.place)
    from app.machines n where n.id = device.machine_id and d.id = is_machine.machine;
  update public.devices p set machine_id = is_machine.machine, maybe_machine_id = null where p.id = device.id;
  if device.ownership = 'employee' then
    perform app.forget_machine(is_machine.machine);
  end if;
  -- The device ID that it had for a while was nobody else's, and its parts would be found twice.
  delete from app.machines d where d.id = device.machine_id and d.id <> is_machine.machine
    and not exists (select from public.devices o where o.machine_id = d.id);
  for old in select * from public.devices o where o.entity_id = device.entity_id and o.machine_id = is_machine.machine and o.id <> device.id
    and o.removed_at is null order by o.id
  loop
    -- It will never hear that a removal was approved, so nobody may think that one ran.
    update public.uninstall_requests r set state = 'refused', reason = 'offline', approved_at = null
      where r.entity_id = old.entity_id and r.device_id = old.id and r.state in ('waiting', 'approved');
    perform app.retire_device(old);
    -- Nobody had it after it was last in contact, when DayDesk was still the earlier one.
    update public.device_assignments a set ends_at = old.last_seen_at
      where a.entity_id = old.entity_id and a.device_id = old.id and a.ends_at = now() and a.starts_at < old.last_seen_at;
  end loop;
  if was is not null then
    perform app.write_audit(device.entity_id, actor, 'Device recognised', 'device', device.id, null, null, device.number || ' is the device that was ' || was,
      case when actor is null then 'system' else 'screen' end);
  end if;
end $function$;
revoke all on function app.is_machine(public.devices, uuid, uuid) from public, anon, authenticated, service_role;

create or replace function app.is_of_clip(clip public.recordings, account text, at timestamp with time zone)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select exists (select from app.credit(clip.device_id, account, at) c where c.location_id is not null
    and c.person_id is not distinct from clip.person_id and (c.person_id is not null or c.area_id = clip.area_id));
$function$;

create function app.is_device_of(device uuid, person uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select exists (select from public.devices p where p.id = device and p.person_id = person)
    or exists (select from public.device_accounts a where a.device_id = device and a.person_id = person);
$function$;
revoke all on function app.is_device_of(uuid, uuid) from public, anon, authenticated, service_role;

create function app.is_private(device uuid, customer uuid, at timestamp with time zone)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select exists (select from public.activity_minutes m where m.entity_id = customer and m.device_id = device
      and m.minute_at = date_trunc('minute', at) and m.state = 'private')
    or exists (select from app.refused_minutes m where m.device_id = device and m.minute_at = date_trunc('minute', at) and m.is_private)
    or exists (select from public.private_time t where t.entity_id = customer and t.device_id = device and t.started_at <= at and t.ended_at > at);
$function$;
revoke all on function app.is_private(uuid, uuid, timestamp with time zone) from public, anon, authenticated, service_role;

create or replace function app.is_spoiled(clip public.recordings, from_at timestamp with time zone, seconds integer)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select exists (
    select from (
      select m.minute_at, m.state = 'private' as is_private, m.person_id is distinct from clip.person_id as is_other
        from public.activity_minutes m where m.entity_id = clip.entity_id and m.device_id = clip.device_id
          and m.minute_at >= date_trunc('minute', from_at) and m.minute_at < from_at + seconds * interval '1 second'
      union all
      select m.minute_at, m.is_private, true from app.refused_minutes m where m.device_id = clip.device_id
          and m.minute_at >= date_trunc('minute', from_at) and m.minute_at < from_at + seconds * interval '1 second') m
    where m.is_private or (m.is_other and
      extract(epoch from least(m.minute_at + interval '1 minute', from_at + seconds * interval '1 second')
        - greatest(m.minute_at, from_at)) >= least(30, seconds / 2.0)));
$function$;

create function app.is_still_there(device uuid, account text, at timestamp with time zone, person uuid, area uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select exists (select from app.credit(device, account, at) c where c.location_id is not null
    and c.person_id is not distinct from person and (c.person_id is not null or c.area_id = area));
$function$;
revoke all on function app.is_still_there(uuid, text, timestamp with time zone, uuid, uuid) from public, anon, authenticated, service_role;

create or replace function app.job_alerts()
 RETURNS text
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select app.raise_silent_devices(now()); $function$;

create or replace function app.job_day_close()
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  place record;
begin
  for place in
    select l.entity_id, l.id, due.yesterday, d::date as day
    from public.locations l join public.entities e on e.id = l.entity_id and e.status <> 'cancelled'
    left join app.closed_days c on c.location_id = l.id
    cross join lateral (select ((now() at time zone l.time_zone) - interval '2 hours')::date - 1 as yesterday) due
    cross join generate_series(greatest(coalesce(c.day + 1, due.yesterday), due.yesterday - 9), due.yesterday, interval '1 day') d
    where l.is_active
  loop
    insert into app.days_to_sum (entity_id, person_id, device_id, day)
      select distinct place.entity_id, u.id, case when u.id is null then a.device_id end, place.day
      from public.device_assignments a
      left join public.users u on u.id = a.person_id
      where a.entity_id = place.entity_id
        and a.starts_at < app.at_midnight(place.day + 1, place.id) and coalesce(a.ends_at > app.at_midnight(place.day, place.id), true)
        and case when a.person_id is null then a.device_use = 'shared' and a.location_id = place.id
          else u.home_location_id = place.id and u.is_monitored end;
    insert into app.closed_days (location_id, day) values (place.id, place.yesterday)
      on conflict (location_id) do update set day = excluded.day;
  end loop;
  return null;
end $function$;

create or replace function app.job_recordings()
 RETURNS text
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  update public.recordings r set state = 'failed', device_offline = coalesce(p.last_seen_at < now() - interval '2 minutes', true)
    from public.devices p where p.entity_id = r.entity_id and p.id = r.device_id and r.state = 'asked'
      and case when r.told_at is null then r.asked_at < now() - interval '3 minutes'
        else app.ends_at(r) < now() - interval '10 minutes' end;
  select null::text;
$function$;

create or replace function app.job_rollout()
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  rollout public.program_rollouts;
  counted app.rollout_count;
begin
  select * into rollout from public.program_rollouts where state = 'running' for no key update;
  if rollout.id is null then
    return null;
  end if;
  counted := app.count_rollout(rollout);
  if counted.bad > counted.given * 0.02 then
    update public.program_rollouts set state = 'stopped' where id = rollout.id;
    perform app.write_system_audits('Update stopped',
      format('%s: %s of %s devices stopped or went silent', rollout.version, counted.bad, counted.given));
    perform app.email_product_admins('rollout_stopped',
      jsonb_build_object('version', rollout.version, 'bad', counted.bad, 'given', counted.given));
  elsif rollout.share = 5 and app.clean_since(rollout) <= clock_timestamp() - interval '24 hours' then
    update public.program_rollouts set share = 100 where id = rollout.id;
    perform app.write_system_audits('Update sent to all devices', rollout.version);
  elsif rollout.share = 5 then
    perform app.choose_first_devices(rollout);
  end if;
  return null;
end $function$;

create or replace function app.job_summaries()
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  due app.days_to_sum;
  tried int;
  problem text;
begin
  while clock_timestamp() < statement_timestamp() + interval '4 seconds' loop
    select * into due from app.days_to_sum d where d.due_at <= now() order by d.due_at, d.id limit 1;
    exit when due.id is null;
    with done as (
      delete from app.days_to_sum d where d.day = due.day and d.due_at <= now()
        and ((due.person_id is not null and d.person_id = due.person_id) or (due.device_id is not null and d.device_id = due.device_id))
      returning d.tries)
    select max(done.tries) + 1 into tried from done;
    begin
      perform app.sum_day(due.entity_id, due.person_id, due.device_id, due.day);
    exception when query_canceled or others then
      insert into app.days_to_sum (entity_id, person_id, device_id, day, due_at, tries)
        values (due.entity_id, due.person_id, due.device_id, due.day, now() + interval '10 minutes', tried);
      if tried = 3 then
        problem := sqlstate;
      end if;
      -- The time that the site allows is over.
      exit when sqlstate = '57014';
    end;
  end loop;
  return problem;
end $function$;

create or replace function app.job_uninstalls()
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  gone record;
  device public.devices;
begin
  for gone in
    select r.id, r.entity_id, r.device_id from public.uninstall_requests r join public.devices p on p.id = r.device_id
    where r.state = 'approved' and greatest(r.approved_at, p.last_seen_at) < now() - interval '1 day'
    order by r.entity_id, r.id
  loop
    perform app.hold_seats(gone.entity_id);
    select * into device from public.devices p where p.id = gone.device_id for no key update;
    -- It may have said goodbye, or come back, while this waited.
    if greatest(device.last_seen_at, '-infinity') < now() - interval '1 day'
      and exists (select from public.uninstall_requests r where r.id = gone.id and r.state = 'approved') then
      perform app.finish_uninstall(device, gone.id);
    end if;
  end loop;
  return null;
end $function$;

create or replace function app.job_usage()
 RETURNS text
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  insert into public.usage_events (entity_id, day, devices_reporting)
  select e.id, app.today() - 1, (
    select count(*) from public.devices p where p.entity_id = e.id and p.last_seen_at > now() - interval '1 day')
  from public.entities e where e.status <> 'cancelled'
  on conflict (entity_id, day) do update set devices_reporting = excluded.devices_reporting;
  select null::text;
$function$;

create or replace function app.judge_day_by_rules()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  rule public.rules;
  most int;
  moment timestamptz;
begin
  for rule in select r.* from public.rules r where r.entity_id = new.entity_id and r.deleted_at is null and r.type in ('late', 'priv')
      and app.rule_state(r) = 'active' order by r.sequence loop
    most := (rule.trigger ->> 'minutes')::int;
    if rule.type = 'priv' then
      if new.private_min > most and new.day_to > now() - interval '1 day' then
        select m.minute_at + interval '1 minute' into moment
          from app.minutes_of(new.entity_id, new.person_id, null, tstzrange(new.day_from, new.day_to)) m
          where m.state = 'private' order by m.minute_at offset most limit 1;
        perform app.fire_day(rule, new, 'priv', moment, '{}');
      end if;
      continue;
    end if;
    -- A device that was offline can still say that the person was there. By the real time and by the rounded one, as for a late login.
    perform app.forget_fires(array(select f.id from public.rule_fires f where f.rule_id = rule.id
      and ((f.once = concat_ws(' ', 'late', new.person_id, new.day) and new.first_at <= new.shift_from + most * interval '1 minute')
        or (f.once = concat_ws(' ', 'early', new.person_id, new.day) and new.last_at >= new.shift_to - most * interval '1 minute'))));
    if new.first_at > new.shift_from + most * interval '1 minute' then
      select m.minute_at into moment from app.minutes_of(new.entity_id, new.person_id, null, tstzrange(new.day_from, new.day_to)) m
        where m.state = 'active' order by m.minute_at limit 1;
      if moment > new.shift_from + most * interval '1 minute' then
        perform app.fire_day(rule, new, 'late', moment, '{}');
      end if;
    end if;
  end loop;
  return null;
end $function$;

create function app.know_machine(device public.devices, identity jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  -- On an employee's own device nothing beyond its name and Windows is known (AD-13).
  told constant text[] := case when device.ownership = 'company' then app.machine_parts(device.entity_id, identity) end;
  is_told constant boolean := coalesce(cardinality(array_remove(told, null)) > 0, false);
  likeness record;
  like_it record;
  machine app.machines;
  maybe uuid := device.maybe_machine_id;
begin
  select d.* into machine from public.devices p join app.machines d on d.id = p.machine_id where p.id = device.id;
  if machine.id is not null and app.merged_parts(machine.parts, told) is not distinct from machine.parts then
    return;
  end if;
  -- One device of a customer at a time, so that two that join at once can't both be new. `hold_for_machine` has done it already.
  perform app.hold_seats(device.entity_id);
  likeness := app.parts_like(machine.parts, told);
  -- Its disk, with DayDesk on it, was put into another device. A single part that differs doesn't say so.
  if likeness.alike = 0 and likeness.other > 1 then
    machine := null;
  end if;
  if is_told and coalesce(likeness.alike, 0) = 0 and coalesce(likeness.other, 0) <> 1 then
    like_it := app.find_machine(device.entity_id, told, array[device.machine_id, device.not_machine_id], device.created_at);
    if like_it.sure is not null then
      -- What it was told to be until now can be another device's, which keeps it.
      if machine.id is null then
        update public.devices p set machine_id = null where p.id = device.id;
        device.machine_id := null;
      end if;
      perform app.is_machine(device, like_it.sure, null);
      machine.id := like_it.sure;
    end if;
    maybe := case when like_it.sure is null then coalesce(like_it.maybe, maybe) end;
  end if;
  if machine.id is null then
    machine := app.new_machine(device.entity_id);
  end if;
  update app.machines d set parts = app.merged_parts(d.parts, told) where d.id = machine.id and is_told;
  update public.devices p set machine_id = machine.id, maybe_machine_id = maybe
    where p.id = device.id and (p.machine_id, p.maybe_machine_id) is distinct from (machine.id, maybe);
end $function$;
revoke all on function app.know_machine(public.devices, jsonb) from public, anon, authenticated, service_role;

create function app.live_commands(device public.devices)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  account constant text := app.account_in(device);
  live public.live_view_sessions;
begin
  for live in select s.* from public.live_view_sessions s where s.entity_id = device.entity_id and s.device_id = device.id and s.ended_at is null
    order by s.id
  loop
    if not app.may_record(device) or account is null or not app.is_still_there(device.id, account, now(), live.person_id, live.area_id) then
      perform app.end_live(live.id, 'person');
    end if;
  end loop;
  return (select coalesce(jsonb_agg(jsonb_build_object('name', 'live_start', 'id', s.id, 'video', l.is_video, 'screen', l.screen_no,
        'seconds', ceil(extract(epoch from s.ends_at - now())))
      || case when l.is_video then jsonb_build_object('sound', s.sound, 'offerNo', l.offer_no) else '{}' end
      || case when l.is_video and l.answer_no < l.offer_no then jsonb_build_object('offer', l.offer) else '{}' end
      order by s.started_at, s.id), '[]')
    from public.live_view_sessions s join app.live_links l on l.session_id = s.id
    where s.entity_id = device.entity_id and s.device_id = device.id and app.is_open(s, l) and (l.offer_no > 0 or not l.is_video))
    || (select coalesce(jsonb_agg(jsonb_build_object('name', 'capture_now', 'id', a.id, 'screen', a.screen_no)
      order by a.asked_at, a.screen_no), '[]')
    from app.asked_shots a where a.device_id = device.id and a.done_at is null and a.asked_at > now() - interval '3 minutes'
      and app.may_record(device) and account is not null and app.is_still_there(device.id, account, now(), a.person_id, a.area_id));
end $function$;
revoke all on function app.live_commands(public.devices) from public, anon, authenticated, service_role;

create function app.live_of_device(device public.devices, session uuid, account text)
 RETURNS public.live_view_sessions
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  live public.live_view_sessions;
begin
  select s.* into live from public.live_view_sessions s join app.live_links l on l.session_id = s.id
    where s.entity_id = device.entity_id and s.device_id = device.id and s.id = session and app.is_open(s, l) for update of s;
  if live.id is not null and not (app.may_record(device) and account is not null
    and app.is_still_there(device.id, account, now(), live.person_id, live.area_id)) then
    perform app.end_live(live.id, 'person');
    return null;
  end if;
  return live;
end $function$;
revoke all on function app.live_of_device(public.devices, uuid, text) from public, anon, authenticated, service_role;

create function app.log_credit(device public.devices, account text, at timestamp with time zone)
 RETURNS TABLE(person_id uuid, location_id uuid, area_id uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select c.* from app.credit(device.id, account, at) c
  where at <= now() and at > now() - interval '10 days' and not app.is_private(device.id, device.entity_id, at)
    and exists (select from public.device_assignments w where w.device_id = device.id and w.account_id is null and w.ownership = 'company'
      and w.starts_at <= at and coalesce(w.ends_at > at, true));
$function$;
revoke all on function app.log_credit(public.devices, text, timestamp with time zone) from public, anon, authenticated, service_role;

create or replace function app.log_page(kind text, page integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  most constant int := 1000;
  customer constant uuid := app.my_entity_id();
begin
  return (
    with mine as materialized (
      select l.*, row_number() over (order by l.at desc, l.id) as place
      from app.logged(array[kind], customer, app.my_person_ids(), app.my_scope_area_ids(), most + 1) l)
    select jsonb_build_object('found', least((select count(*) from mine), most), 'more', (select count(*) from mine) > most,
      'rows', (select coalesce(jsonb_agg(m.facts || jsonb_build_object('id', m.id, 'at', m.at,
          'time_zone', coalesce(app.zone_of(m.person_id, m.device_id), 'Asia/Kolkata'), 'device', p.number, 'use', p.device_use,
          'person', (select trim(u.first_name || ' ' || u.last_name) from public.users u where u.id = m.person_id)) order by m.place), '[]')
        from mine m join public.devices p on p.id = m.device_id
        where m.place <= most and m.place > (greatest(page, 1)::bigint - 1) * 50 and m.place <= greatest(page, 1)::bigint * 50)));
end $function$;

create function app.logged(kinds text[], customer uuid, people uuid[], places uuid[], most integer, one_device uuid DEFAULT NULL::uuid)
 RETURNS TABLE(kind text, id uuid, at timestamp with time zone, device_id uuid, person_id uuid, facts jsonb)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  log record;
  rows text;
begin
  for log in select * from (values
    ('usb', 'usb_events', 'happened_at', 1,
      'jsonb_build_object(''usb_device'', e.usb_device, ''event'', case when e.is_plugged_in then ''plugged_in'' else ''removed'' end)'),
    ('scans', 'scan_events', 'happened_at', 1, 'jsonb_build_object(''scanner'', e.scanner, ''app'', e.app_name, ''file'', e.file_name)'),
    ('clipboard', 'clipboard_events', 'happened_at', 1, 'jsonb_build_object(''text'', e.copied_text, ''image'', e.copied_text is null)'),
    ('location', 'location_snapshots', 'happened_at', 1, 'jsonb_build_object(''place'', e.place)'),
    ('print', 'print_jobs', 'printed_at', 1, 'jsonb_build_object(''document'', e.document)'),
    ('sign_ins', 'failed_signins', 'happened_at', 20, null)) v (kind, name, moment, times, facts)
    where v.kind = any (kinds)
  loop
    rows := format('((select * from public.%1$I e where e.entity_id = $1 and e.person_id = any ($2) and e.%2$I > $6
          and ($5 is null or e.device_id = $5) order by e.%2$I desc, e.id limit $4 * %3$s)
        union all (select * from public.%1$I e where e.entity_id = $1 and e.person_id is null and e.area_id = any ($3) and e.%2$I > $6
          and ($5 is null or e.device_id = $5) order by e.%2$I desc, e.id limit $4 * %3$s))', log.name, log.moment, log.times);
    return query execute case when log.kind <> 'sign_ins' then
      format('select %L, e.id, e.%2$I, e.device_id, e.person_id, %3$s from %4$s e order by e.%2$I desc, e.id limit $4',
        log.kind, log.moment, log.facts, rows)
    else format($q$
      select 'sign_ins', (array_agg(b.id order by b.happened_at desc))[1], max(b.happened_at), b.device_id,
        (array_agg(b.person_id order by b.happened_at desc))[1], jsonb_build_object('account', b.account_name, 'attempts', count(*))
      from (
        select a.*, count(*) filter (where a.is_first) over (partition by a.device_id, a.account_name order by a.happened_at, a.id) as burst
        from (
          select f.*, coalesce(f.happened_at - lag(f.happened_at) over (partition by f.device_id, f.account_name order by f.happened_at, f.id)
            > interval '10 minutes', true) as is_first
          from %s f) a) b
      group by b.device_id, b.account_name, b.burst order by 3 desc, 2 limit $4$q$, rows) end
    using customer, people, places, most, one_device, app.kept_from(case log.kind when 'clipboard' then 'clipboard' else 'log' end);
  end loop;
end $function$;
revoke all on function app.logged(text[], uuid, uuid[], uuid[], integer, uuid) from public, anon, authenticated, service_role;

create function app.mark_idle(device public.devices, person uuid, first_at timestamp with time zone, last_at timestamp with time zone, idle_after integer)
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  with near as (
    select m.minute_at, m.keys = 0 and m.clicks = 0 and not m.mouse_active as still
    from public.activity_minutes m
    where m.entity_id = device.entity_id and m.device_id = device.id and m.person_id is not distinct from person
      and m.state in ('active', 'idle')
      and m.minute_at between first_at - idle_after * interval '1 minute' and last_at + idle_after * interval '1 minute'
  ),
  gaps as (
    select min(g.minute_at) as from_at, max(g.minute_at) as to_at
    from (select n.minute_at, n.minute_at - row_number() over (order by n.minute_at) * interval '1 minute' as together
      from near n where n.still) g
    group by g.together having count(*) >= idle_after
  )
  update public.activity_minutes m set state = 'idle' from gaps
  where m.entity_id = device.entity_id and m.device_id = device.id and m.person_id is not distinct from person
    and m.minute_at between gaps.from_at and gaps.to_at and m.state = 'active';
$function$;
revoke all on function app.mark_idle(public.devices, uuid, timestamp with time zone, timestamp with time zone, integer) from public, anon, authenticated, service_role;

create function app.may_record(device public.devices)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select device.seat_state = 'ok' and app.has_bought(device.entity_id, 'monitoring') and not exists (
    select from public.entities e where e.id = device.entity_id and e.locked_at <= now() - interval '15 days');
$function$;
revoke all on function app.may_record(public.devices) from public, anon, authenticated, service_role;

create function app.maybe_number(device public.devices)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select o.number from public.devices o where o.entity_id = device.entity_id and o.machine_id = device.maybe_machine_id and o.id <> device.id
    and not exists (select from public.devices l where l.entity_id = device.entity_id and l.machine_id = device.maybe_machine_id
      and l.removed_at is null and l.last_seen_at > device.created_at)
  order by o.sequence desc limit 1;
$function$;
revoke all on function app.maybe_number(public.devices) from public, anon, authenticated, service_role;

create or replace function app.media_clips(customer uuid, f jsonb)
 RETURNS SETOF public.recordings
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select r.* from public.recordings r where (f ->> 'clips')::boolean and r.entity_id = customer and r.state = 'saved' and r.file_path is not null
    and r.asked_at >= (f ->> 'from_at')::timestamptz and r.asked_at < (f ->> 'to_at')::timestamptz and r.asked_at > app.kept_from('recording', customer)
    and case when f ->> 'person' is not null then r.person_id = (f ->> 'person')::uuid
      else r.device_id = (f ->> 'device')::uuid and r.person_id is null and r.area_id = any (array(select jsonb_array_elements_text(f -> 'places')::uuid)) end;
$function$;

create or replace function app.media_shots(customer uuid, f jsonb)
 RETURNS SETOF public.screenshots
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select s.* from (
      select a.* from public.screenshots a where f ->> 'person' is not null and a.entity_id = customer and a.person_id = (f ->> 'person')::uuid
        and a.taken_at >= (f ->> 'from_at')::timestamptz and a.taken_at < (f ->> 'to_at')::timestamptz
      union all
      select a.* from public.screenshots a where f ->> 'person' is null and a.entity_id = customer and a.device_id = (f ->> 'device')::uuid and a.person_id is null
        and a.area_id = any (array(select jsonb_array_elements_text(f -> 'places')::uuid))
        and a.taken_at >= (f ->> 'from_at')::timestamptz and a.taken_at < (f ->> 'to_at')::timestamptz) s
  where s.taken_at > app.kept_from('screenshot', customer) and not app.is_private(s.device_id, customer, s.taken_at)
    and (f ->> 'hour' is null or extract(hour from s.taken_at at time zone (f ->> 'zone')) = (f ->> 'hour')::int);
$function$;

create function app.minutes_of(customer uuid, person uuid, device uuid, hours tstzrange)
 RETURNS TABLE(minute_at timestamp with time zone, state text, keys integer, clicks integer, mouse_active boolean, device_id uuid, area_id uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select distinct on (m.minute_at) m.minute_at, m.state, m.keys, m.clicks, m.mouse_active, m.device_id, m.area_id
  from (
    select * from public.activity_minutes a
    where person is not null and a.entity_id = customer and a.person_id = person
      and a.minute_at >= lower(hours) and a.minute_at < upper(hours)
    union all
    select * from public.activity_minutes a
    where person is null and a.entity_id = customer and a.device_id = device and a.person_id is null
      and a.minute_at >= lower(hours) and a.minute_at < upper(hours)
  ) m
  order by m.minute_at, m.keys + m.clicks + m.mouse_active::int desc,
    array_position(array['private', 'active', 'idle', 'locked'], m.state), m.device_id;
$function$;
revoke all on function app.minutes_of(uuid, uuid, uuid, tstzrange) from public, anon, authenticated, service_role;

create or replace function app.my_device_ids()
 RETURNS uuid[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  customer constant uuid := app.my_entity_id();
  people uuid[];
  places uuid[];
begin
  if app.sees_everyone() then
    return array(select id from public.devices where entity_id = customer);
  end if;
  people := app.my_person_ids();
  places := app.my_scope_area_ids();
  return array(
    select id from public.devices where entity_id = customer and person_id = any (people)
    union
    select id from public.devices where entity_id = customer and person_id is null and area_id = any (places)
    union
    select device_id from public.device_accounts where entity_id = customer and person_id = any (people));
end $function$;

create or replace function app.my_uninstall(request uuid)
 RETURNS public.uninstall_requests
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  me constant public.users := app.need_right('uninstall.approve');
  asked public.uninstall_requests;
begin
  perform from public.devices p where p.entity_id = me.entity_id
    and p.id = (select r.device_id from public.uninstall_requests r where r.entity_id = me.entity_id and r.id = request)
    for no key update;
  select * into asked from public.uninstall_requests r
    where r.entity_id = me.entity_id and r.id = request and r.approver_id = me.id for update;
  if asked.id is null then
    raise exception 'not_found';
  elsif not app.can_be_approved(asked) then
    raise exception 'expired';
  end if;
  return asked;
end $function$;

create function app.new_path(customer uuid, device uuid, at timestamp with time zone, ending text)
 RETURNS text
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select format('%s/%s/%s/%s.%s', customer, device, to_char(at at time zone 'UTC', 'YYYY-MM'), gen_random_uuid(), ending);
$function$;
revoke all on function app.new_path(uuid, uuid, timestamp with time zone, text) from public, anon, authenticated, service_role;

create or replace function app.new_uninstall_code(asked public.uninstall_requests, new_code_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if coalesce(new_code_hash, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid';
  end if;
  update public.sign_in_codes c set used_at = now()
    where c.entity_id = asked.entity_id and c.uninstall_id = asked.id and c.used_at is null;
  insert into public.sign_in_codes (entity_id, user_id, purpose, code_hash, uninstall_id)
    values (asked.entity_id, asked.approver_id, 'uninstall', new_code_hash, asked.id);
  update public.uninstall_requests r set code_unsent = false where r.id = asked.id and r.code_unsent;
  return (
    select jsonb_build_object('email', l.email, 'first_name', u.first_name, 'device', p.number, 'company', e.name)
    from public.users u join public.user_logins l on l.user_id = u.id join public.entities e on e.id = u.entity_id
      join public.devices p on p.id = asked.device_id
    where u.id = asked.approver_id);
end $function$;

create or replace function app.note_apps(d public.daily_summaries)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  one record;
  still text[] := '{}';
begin
  if (select count(*) from (select from public.daily_summaries e where e.entity_id = d.entity_id and e.person_id = d.person_id
      and e.day < d.day and e.worked_min > 0 limit 5) known) = 5
  then
    for one in
      select s.id, s.name from unnest(d.apps, d.app_min) a (id, minutes)
      join app.apps_seen s on s.id = a.id
      join app.judge_ids(d.entity_id, d.team_ids, d.apps) j on j.id = a.id and j.verdict = 'unproductive'
      where a.minutes >= 5 and not exists (select from public.daily_summaries e where e.entity_id = d.entity_id and e.person_id = d.person_id
        and e.day < d.day and e.apps @> array[a.id])
      order by a.minutes desc, s.id limit 10
    loop
      still := still || one.id::text;
      perform app.flag(d, 'new_app', one.id::text, null, d.first_at, one.name, jsonb_build_object('app', one.name));
      -- A device that was offline can tell later that an earlier day was the first.
      delete from public.anomaly_flags f where f.entity_id = d.entity_id and f.person_id = d.person_id and f.kind = 'new_app'
        and f.mark = one.id::text and f.day > d.day;
    end loop;
  end if;
  perform app.unflag(d, 'new_app', still);
  still := '{}';
  for one in
    select s.id, s.name, a.minutes from unnest(d.apps, d.app_min) a (id, minutes) join app.apps_seen s on s.id = a.id
    where s.kind = 'app' and exists (select from unnest(app.input_tools()) t (part) where strpos(lower(s.name), t.part) > 0)
  loop
    still := still || ('app ' || one.id);
    perform app.flag(d, 'steady_input', 'app ' || one.id, null, d.first_at, one.name, jsonb_build_object('app', one.name, 'minutes', one.minutes));
  end loop;
  delete from public.anomaly_flags f where f.entity_id = d.entity_id and f.person_id = d.person_id and f.day = d.day
    and f.kind = 'steady_input' and f.mark like 'app %' and f.mark <> all (still);
end $function$;

create function app.note_days(device public.devices, person uuid, first_at timestamp with time zone, last_at timestamp with time zone)
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  insert into app.days_to_sum (entity_id, person_id, device_id, day)
    select device.entity_id, person, case when person is null then device.id end, d::date
    from generate_series(app.day_of(person, device.id, first_at), app.day_of(person, device.id, last_at), interval '1 day') d;
$function$;
revoke all on function app.note_days(public.devices, uuid, timestamp with time zone, timestamp with time zone) from public, anon, authenticated, service_role;

create function app.note_failed_signin(device public.devices, at timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  enough constant int := (app.alert_rule(device.entity_id, 'failed_signins')).limit_value;
  dealt_with constant timestamptz := coalesce((select max(a.resolved_at) from public.alerts a where a.entity_id = device.entity_id
    and a.device_id = device.id and a.type = 'failed_signins' and a.fired_at between at - interval '10 minutes' and at + interval '10 minutes'), '-infinity');
begin
  update public.alerts a set count = greatest(1, (select count(*) from public.failed_signins f where f.entity_id = device.entity_id and f.device_id = device.id
      and f.happened_at between a.fired_at - interval '10 minutes' and a.fired_at + interval '10 minutes'
      and (f.happened_at <= dealt_with) = (at <= dealt_with)))
    where a.entity_id = device.entity_id and a.device_id = device.id and a.type = 'failed_signins' and (a.state = 'resolved') = (at <= dealt_with)
      and a.fired_at between at - interval '10 minutes' and at + interval '10 minutes';
  if found then
    return;
  end if;
  insert into public.alerts (entity_id, device_id, person_id, type, fired_at, count)
    select device.entity_id, device.id, f.person_id, 'failed_signins', f.happened_at, t.together
    from public.failed_signins f
    cross join lateral (select count(*) as together from public.failed_signins e where e.entity_id = device.entity_id and e.device_id = device.id
      and e.happened_at between f.happened_at - interval '10 minutes' and f.happened_at and e.happened_at > dealt_with) t
    where f.entity_id = device.entity_id and f.device_id = device.id and f.happened_at between at and at + interval '10 minutes'
      and f.happened_at > dealt_with and t.together >= enough
    order by f.happened_at, f.id limit 1;
end $function$;
revoke all on function app.note_failed_signin(public.devices, timestamp with time zone) from public, anon, authenticated, service_role;

create or replace function app.note_long_idle(d public.daily_summaries)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  most constant int := (app.alert_rule(d.entity_id, 'long_idle')).limit_value;
  at_lunch constant public.break_policies := app.break_rule(d.entity_id, tstzrange(d.day_from, d.day_to));
  lunch tstzmultirange;
  one record;
  known uuid;
  still_true uuid[] := '{}';
begin
  if d.first_at is null then
    return;
  end if;
  select range_agg(tstzrange((o.day + w.from_minute * interval '1 minute') at time zone d.time_zone,
      (o.day + w.to_minute * interval '1 minute') at time zone d.time_zone)) into lunch
    from public.lunch_windows w cross join (values (d.day), (d.day + 1)) o (day)
    where w.entity_id = d.entity_id and w.location_id = (select u.home_location_id from public.users u where u.id = d.person_id);
  for one in
    with m as (select * from app.minutes_of(d.entity_id, d.person_id, null, tstzrange(d.day_from, d.day_to))),
    active as (select min(m.minute_at) as first_at, max(m.minute_at) as last_at from m where m.state = 'active'),
    still as (
      select m.minute_at, m.minute_at - row_number() over (order by m.minute_at) * interval '1 minute' as together
      from m, active a where m.state in ('idle', 'locked') and m.minute_at >= greatest(a.first_at, d.shift_from)
        and m.minute_at < coalesce(d.shift_to, a.last_at)
    ),
    times as (
      select min(s.minute_at) as from_at, max(s.minute_at) + interval '1 minute' as to_at, count(*)::int as minutes
      from still s group by s.together having count(*) > most
    )
    select t.*, t.from_at + l.allowed * interval '1 minute' as passed_at, l.allowed
    from times t cross join lateral (select case when lunch && tstzrange(t.from_at, t.to_at)
      then greatest(most, at_lunch.lunch_minutes + at_lunch.grace_minutes) else most end as allowed) l
    where t.minutes > l.allowed order by t.from_at
  loop
    select a.id into known from public.alerts a where a.entity_id = d.entity_id and a.person_id = d.person_id and a.type = 'long_idle'
      and a.fired_at > one.from_at and a.fired_at <= one.to_at order by a.fired_at limit 1;
    if known is null then
      insert into public.alerts (entity_id, person_id, type, fired_at, detail) values (d.entity_id, d.person_id, 'long_idle', one.passed_at,
        jsonb_build_object('minutes', one.minutes, 'limit', one.allowed)) returning id into known;
    else
      update public.alerts a set detail = jsonb_build_object('minutes', one.minutes, 'limit', one.allowed)
        where a.id = known and (a.detail ->> 'minutes')::int <> one.minutes;
    end if;
    -- None when the rule is off or the place is silenced.
    if known is not null then
      still_true := still_true || known;
    end if;
  end loop;
  -- Another device of theirs can tell later that they were at work.
  delete from public.alerts a where a.entity_id = d.entity_id and a.person_id = d.person_id and a.type = 'long_idle'
    and a.fired_at >= d.day_from and a.fired_at < d.day_to and a.id <> all (still_true) and a.state = 'new' and a.notes = '[]';
end $function$;

create or replace function app.note_off_hours(d public.daily_summaries)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  hours tstzmultirange;
  odd record;
begin
  select range_agg(tstzrange((o.day + t.starts) at time zone d.time_zone - interval '1 hour',
      (o.day + t.ends + case when t.ends <= t.starts then interval '1 day' else '0' end) at time zone d.time_zone + interval '1 hour')) into hours
    from jsonb_array_elements(app.working_hours(d.person_id)) h
    cross join lateral (select (h ->> 'from')::time as starts, (h ->> 'to')::time as ends) t
    cross join (values (d.day - 1), (d.day), (d.day + 1)) o (day)
    where h -> 'days' @> to_jsonb(extract(isodow from o.day)::int);
  select min(m.minute_at) as since, count(*) as minutes, (array_agg(m.device_id order by m.minute_at))[1] as device_id into odd
    from app.minutes_of(d.entity_id, d.person_id, null, tstzrange(d.day_from, d.day_to)) m
    where m.state = 'active' and not coalesce(m.minute_at <@ hours, false)
      and not coalesce(m.minute_at >= d.shift_from - interval '1 hour' and m.minute_at < d.shift_to + interval '1 hour', false);
  if odd.minutes >= 30 then
    perform app.flag(d, 'off_hours', '', odd.device_id, odd.since, null, jsonb_build_object('at', odd.since, 'minutes', odd.minutes));
  else
    perform app.unflag(d, 'off_hours');
  end if;
end $function$;

create or replace function app.note_other_user(d public.daily_summaries)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  usual constant app.usual := app.usual_of(d);
  input record;
  hours record;
  facts jsonb;
  since timestamptz;
  device uuid;
  rule public.rules;
  theirs record;
begin
  if usual.from_minute is not null then
    select * into input from app.first_unlike(d, usual, 30);
    select * into hours from app.odd_hours(d, usual);
  else
    select null::timestamptz as until, null::uuid as device_id, null::jsonb as facts into input;
    hours := input;
  end if;
  since := least(input.until, hours.until);
  if since is null then
    perform app.unflag(d, 'other_user');
    perform app.forget_alert(d.entity_id, d.person_id, d.day, 'possible_other_user');
  else
    facts := coalesce(input.facts, '{}') || coalesce(hours.facts, '{}');
    device := case when input.until = since then input.device_id else hours.device_id end;
    perform app.flag(d, 'other_user', '', device, since, null, facts);
    insert into public.alerts (entity_id, device_id, person_id, type, day, fired_at, detail)
      values (d.entity_id, device, d.person_id, 'possible_other_user', d.day, since, facts)
      on conflict (entity_id, person_id, day, type) where day is not null
      do update set detail = excluded.detail where alerts.detail is distinct from excluded.detail;
  end if;
  for rule in select r.* from public.rules r where r.entity_id = d.entity_id and r.type = 'pattern' and r.deleted_at is null
      and app.rule_state(r) = 'active' order by r.sequence loop
    theirs := null;
    if usual.from_minute is not null then
      -- In less than 10 minutes nobody's pace can be told.
      select * into theirs from app.first_unlike(d, usual, greatest((rule.trigger ->> 'minutes')::int, 10));
    end if;
    if theirs.until is null then
      perform app.forget_fires(array(select f.id from public.rule_fires f where f.rule_id = rule.id
        and f.once = concat_ws(' ', 'pattern', d.person_id, d.day)));
    else
      perform app.fire_day(rule, d, 'pattern', theirs.until, '{}');
    end if;
  end loop;
end $function$;

create function app.note_places(device public.devices, minutes jsonb, place text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  since constant timestamptz := (select e.location_since from public.entities e where e.id = device.entity_id);
  first_at timestamptz;
  last_at timestamptz;
begin
  if since is null then
    return;
  end if;
  select min(app.moment(m, 'at')), max(app.moment(m, 'at')) into first_at, last_at from jsonb_array_elements(minutes) m;
  -- Two devices of one person that send at the same moment wait for each other.
  perform pg_advisory_xact_lock(hashtextextended('place ' || w.person_id, 0)) from (
    select distinct m.person_id from public.activity_minutes m where m.entity_id = device.entity_id and m.device_id = device.id
      and m.minute_at >= date_trunc('minute', first_at) and m.minute_at <= last_at and m.person_id is not null order by 1) w;
  loop
    insert into public.location_snapshots (entity_id, device_id, person_id, location_id, area_id, happened_at, place)
      select m.entity_id, m.device_id, m.person_id, m.location_id, m.area_id, m.minute_at,
        case when m.minute_at > now() - interval '15 minutes' then nullif(left(trim(place), 120), '') end
      from public.activity_minutes m cross join lateral (select app.zone_of(m.person_id, m.device_id) as zone) z
      where m.entity_id = device.entity_id and m.device_id = device.id and m.state = 'active' and m.minute_at >= since
        and m.minute_at >= date_trunc('minute', first_at) and m.minute_at <= last_at and m.minute_at > now() - interval '10 days'
        and exists (select from public.device_assignments w where w.device_id = device.id and w.account_id is null and w.ownership = 'company'
          and w.starts_at <= m.minute_at and coalesce(w.ends_at > m.minute_at, true))
        and not exists (select from public.location_snapshots s where s.entity_id = device.entity_id
          and s.person_id is not distinct from m.person_id and (m.person_id is not null or s.device_id = device.id)
          and s.happened_at > m.minute_at - interval '4 hours' and s.happened_at < m.minute_at + interval '4 hours'
          and (s.happened_at at time zone z.zone)::date = (m.minute_at at time zone z.zone)::date)
      order by m.minute_at limit 1;
    exit when not found;
  end loop;
end $function$;
revoke all on function app.note_places(public.devices, jsonb, text) from public, anon, authenticated, service_role;

create function app.note_uninstall(device public.devices, actor uuid, what text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if (app.hit('uninstall noted ' || device.id, 100, '1 hour', '1 hour')).wait_seconds = 0 then
    perform app.write_audit(device.entity_id, actor, 'Uninstall', 'device', device.id, null, null,
      'Uninstall attempt on ' || device.number || ' · ' || what, case when actor is null then 'system' else 'screen' end);
  end if;
  perform app.raise_alert(device, 'uninstall', now());
end $function$;
revoke all on function app.note_uninstall(public.devices, uuid, text) from public, anon, authenticated, service_role;

create function app.notice_of(device public.devices)
 RETURNS integer
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select case when app.version_parts(device.program_version) >= '{0,1,12}' then 2 else 1 end;
$function$;
revoke all on function app.notice_of(public.devices) from public, anon, authenticated, service_role;

create function app.odd_hours(d public.daily_summaries, usual app.usual)
 RETURNS TABLE(until timestamp with time zone, device_id uuid, facts jsonb)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with odd as (
    select m.minute_at, m.device_id, row_number() over (order by m.minute_at) as place
    from app.minutes_of(d.entity_id, d.person_id, null, tstzrange(d.day_from, d.day_to)) m
    where m.state = 'active' and not coalesce(m.minute_at >= d.shift_from and m.minute_at < d.shift_to, false)
      and not extract(epoch from (m.minute_at at time zone d.time_zone) - d.day) / 60 between usual.from_minute and usual.to_minute - 1
  )
  select max(o.minute_at) filter (where o.place = 121) + interval '1 minute', (array_agg(o.device_id) filter (where o.place = 121))[1],
    jsonb_build_object('minutes', count(*), 'from', min(o.minute_at), 'to', max(o.minute_at) + interval '1 minute',
      'usual_from', to_char(time '00:00' + usual.from_minute * interval '1 minute', 'HH24:MI'),
      'usual_to', to_char(time '00:00' + usual.to_minute * interval '1 minute', 'HH24:MI'))
  from odd o having count(*) > 120;
$function$;
revoke all on function app.odd_hours(public.daily_summaries, app.usual) from public, anon, authenticated, service_role;

create or replace function app.oldest_of(customer uuid, kind text, before timestamp with time zone)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  one record;
  found_at timestamptz;
  oldest timestamptz;
begin
  for one in select t.name, t.moment from app.captured_tables() t where t.kind = oldest_of.kind loop
    if one.name = 'print_pages' then
      select min(j.printed_at) into found_at from public.print_jobs j where j.entity_id = customer and j.printed_at < before
        and exists (select from public.print_pages g where g.entity_id = customer and g.print_job_id = j.id);
    elsif one.name in ('daily_summaries', 'alerts') then
      execute format('select min(t.%I) from public.%I t where t.entity_id = $1 and t.%1$I < $2', one.moment, one.name)
        into found_at using customer, before;
    else
      -- Device by device, because that is how they are found quickly.
      execute format('select min(o.at) from public.devices p cross join lateral (select t.%1$I as at from public.%2$I t
          where t.entity_id = p.entity_id and t.device_id = p.id and t.%1$I < $2 order by t.%1$I limit 1) o where p.entity_id = $1',
        one.moment, one.name) into found_at using customer, before;
    end if;
    oldest := least(oldest, found_at);
  end loop;
  return oldest;
end $function$;

create function app.outside_private(device public.devices, at timestamp with time zone)
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select case when app.is_private(device.id, device.entity_id, at) then coalesce(
      (select max(m.minute_at) + interval '1 minute' from public.activity_minutes m
        where m.entity_id = device.entity_id and m.device_id = device.id and m.minute_at < at and m.minute_at > at - interval '1 day'
          and m.state <> 'private'),
      date_trunc('minute', at)) else at end;
$function$;
revoke all on function app.outside_private(public.devices, timestamp with time zone) from public, anon, authenticated, service_role;

create or replace function app.device_account_changed()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if tg_op = 'UPDATE' then
    if old.person_id is not distinct from new.person_id then
      return null;
    end if;
    perform app.end_assignment(new.device_id, new.id);
  end if;
  if new.person_id is not null then
    insert into public.device_assignments (entity_id, device_id, account_id, person_id)
      values (new.entity_id, new.device_id, new.id, new.person_id);
  end if;
  return null;
end $function$;

create or replace function app.device_capture_ends()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  was public.capture_settings;
begin
  delete from public.capture_settings s where s.entity_id = new.entity_id and s.device_id = new.id returning s.* into was;
  if was.id is not null then
    perform app.write_audit(new.entity_id, app.my_user_id(), 'Capture setting removed', 'capture_setting', was.id,
      app.capture_words(was), null, new.number);
  end if;
  return null;
end $function$;

create function app.device_card(p public.devices, people uuid[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object('id', p.id, 'number', p.number, 'windowsName', p.windows_name,
    'programVersion', p.program_version, 'seat', p.seat_state, 'use', p.device_use, 'ownership', p.ownership,
    'lastSeenAt', p.last_seen_at, 'clockOffsetSeconds', p.clock_offset_seconds,
    'person', (select trim(u.first_name || ' ' || coalesce(u.last_name, '')) from public.users u where u.id = p.person_id),
    'location', (select l.name from public.locations l where l.id = p.location_id),
    'area', (select a.name from public.areas a where a.id = p.area_id),
    'accountCount', c.all_of_them, 'unmatched', c.unmatched,
    -- Minutes arrive every 5 minutes, so what the last one says holds for 15. It says nothing about someone the reader
    -- doesn't see, or who had the device before.
    'doing', case when p.seat_state <> 'ok' then null
      when p.ownership = 'employee' and p.signed_in_account_id is null then 'not_in_account'
      when (select case when (m.person_id is null or m.person_id = any (people))
          and (p.person_id is null or m.person_id = p.person_id) then m.state end
        from public.activity_minutes m where m.entity_id = p.entity_id and m.device_id = p.id
          and m.minute_at >= now() - interval '15 minutes' and m.minute_at <= now()
        order by m.minute_at desc, m.state limit 1) in ('idle', 'locked') then 'idle' end)
  from (select count(*) as all_of_them, count(*) filter (where a.person_id is null) as unmatched
    from public.device_accounts a where p.device_use = 'multi_user' and a.device_id = p.id
      and (a.person_id is null or a.person_id = any (people))) c;
$function$;
revoke all on function app.device_card(public.devices, uuid[]) from public, anon, authenticated, service_role;

create or replace function app.device_changed()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if tg_op = 'UPDATE' then
    if (old.seat_state = 'ok', old.device_use, old.ownership, old.person_id, old.area_id)
      is not distinct from (new.seat_state = 'ok', new.device_use, new.ownership, new.person_id, new.area_id)
    then
      return null;
    end if;
    perform app.end_assignment(new.id, null);
  end if;
  if new.seat_state = 'ok' then
    insert into public.device_assignments (entity_id, device_id, device_use, ownership, person_id, location_id, area_id)
      values (new.entity_id, new.id, new.device_use, new.ownership, new.person_id, new.location_id, new.area_id);
  end if;
  return null;
end $function$;

create or replace function app.device_of_key(device_key text)
 RETURNS public.devices
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  found_device public.devices;
begin
  -- The seats are held before the device, as everywhere.
  perform app.hold_seats(k.entity_id) from public.device_keys k join public.devices p on p.id = k.device_id
    where k.key_hash = app.fingerprint(device_key) and k.cancelled_at is null and p.removed_at is not null;
  select p.* into found_device
  from public.device_keys k
  join public.devices p on p.id = k.device_id
  join public.entities e on e.id = p.entity_id
  where k.key_hash = app.fingerprint(device_key) and k.cancelled_at is null and e.status <> 'cancelled'
  for no key update of p;
  if found_device.id is null then
    raise exception 'forbidden';
  end if;
  return case when found_device.removed_at is null then found_device else app.came_back(found_device) end;
end $function$;

create or replace function app.device_returned()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  insert into app.days_to_sum (entity_id, person_id, device_id, day)
    select d.entity_id, d.person_id, d.device_id, d.day from public.daily_summaries d
    where d.entity_id = new.entity_id and d.state = 'no_data' and d.day >= (old.last_seen_at - interval '1 day')::date
      and (d.device_id = new.id or d.person_id in (
        select a.person_id from public.device_assignments a where a.entity_id = new.entity_id and a.device_id = new.id));
  return null;
end $function$;

create function app.device_set_up(device public.devices)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object('use', device.device_use, 'ownership', device.ownership, 'person_id', device.person_id, 'area_id', device.area_id,
    'work_accounts', (select jsonb_agg(app.account_name(a.name) order by app.account_name(a.name))
      from public.device_accounts a where a.device_id = device.id and a.is_work_account));
$function$;
revoke all on function app.device_set_up(public.devices) from public, anon, authenticated, service_role;

create function app.device_settings(device public.devices)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select case when not app.may_record(device) then jsonb_build_object('record', false)
    else jsonb_build_object(
      'record', true,
      'idleAfterMinutes', case when not (device.device_use = 'personal' and device.ownership = 'company' and (
          select count(*) from public.device_accounts o where o.device_id = device.id and o.last_used_at > now() - interval '7 days') > 1)
        then e.idle_after_minutes end,
      'company', e.name,
      'noticeVersion', app.notice_of(device),
      'wholePcSignals', device.ownership = 'company',
      'clipboard', e.clipboard_since is not null,
      'privateMinutes', e.private_limit_minutes,
      'accounts', coalesce((
        select jsonb_agg(jsonb_build_object('name', a.name, 'fingerprint', a.fingerprint)
            || case when device.device_use = 'multi_user' and a.person_id is null then '{"record": false}'
              else app.account_settings(device, coalesce(device.person_id, a.person_id)) end
          order by app.account_name(a.name), a.id)
        from public.device_accounts a
        where a.device_id = device.id and (a.is_work_account or (device.device_use = 'multi_user' and a.person_id is not null))), '[]'),
      'otherAccounts', case when device.ownership = 'employee' then jsonb_build_object('record', false)
        else app.account_settings(device, device.person_id) end) end
  from public.entities e where e.id = device.entity_id;
$function$;
revoke all on function app.device_settings(public.devices) from public, anon, authenticated, service_role;

create function app.device_to_manage(device uuid)
 RETURNS public.devices
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  mine constant uuid[] := app.my_device_ids();
  found_device public.devices;
begin
  if not app.can('devices.manage') then
    raise exception 'forbidden';
  end if;
  perform app.hold_seats(app.my_entity_id());
  select * into found_device from public.devices p
    where p.id = device_to_manage.device and p.entity_id = app.my_entity_id() and p.id = any (mine) and p.removed_at is null for update;
  if found_device.id is null then
    raise exception 'not_found';
  end if;
  return found_device;
end $function$;
revoke all on function app.device_to_manage(uuid) from public, anon, authenticated, service_role;

create or replace function app.devices_came_or_went()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform app.settle_seats(c.entity_id) from (select distinct entity_id from changed where seat_state <> 'unassigned') c;
  return null;
end $function$;

create or replace function app.devices_follow_person()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  device record;
begin
  if new.status = 'deactivated' and old.status <> 'deactivated' then
    perform app.hold_seats(new.entity_id);
    update public.device_accounts a set person_id = null where a.entity_id = new.entity_id and a.person_id = new.id;
    for device in
      update public.devices p set seat_state = 'unassigned', device_use = null, ownership = null, person_id = null
        where p.entity_id = new.entity_id and p.person_id = new.id returning p.id, p.number
    loop
      perform app.write_audit(new.entity_id, app.my_user_id(), 'Device unassigned', 'device', device.id, null, null,
        device.number || ': its person left', 'system');
    end loop;
  elsif new.area_id is distinct from old.area_id then
    update public.devices p set location_id = new.home_location_id, area_id = new.area_id
      where p.entity_id = new.entity_id and p.person_id = new.id;
  end if;
  return null;
end $function$;

create or replace function app.devices_of(person uuid)
 RETURNS SETOF public.devices
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select p.* from public.devices p where p.id in (
    select a.device_id from public.device_assignments a join public.users u on u.entity_id = a.entity_id and u.id = a.person_id
    where a.person_id = devices_of.person and a.ends_at is null);
$function$;

create or replace function app.plan_from(typed jsonb, yearly boolean)
 RETURNS public.subscriptions
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  plan public.subscriptions;
  set_up constant public.platform_settings := (select s from public.platform_settings s);
begin
  plan.plan := typed ->> 'plan';
  perform app.need(plan.plan in ('monitoring', 'work', 'both'), 'plan');
  perform app.need(typed ->> 'device_seats' ~ '^[0-9]{1,6}$', 'device_seats');
  perform app.need(typed ->> 'work_seats' ~ '^[0-9]{1,6}$', 'work_seats');
  plan.device_seats := typed ->> 'device_seats';
  plan.work_seats := typed ->> 'work_seats';
  perform app.need(plan.device_seats <= 100000 and (plan.device_seats = 0) = (plan.plan = 'work'), 'device_seats');
  perform app.need(plan.work_seats <= 100000 and (plan.work_seats = 0) = (plan.plan = 'monitoring'), 'work_seats');
  plan.price := typed ->> 'price';
  plan.currency := set_up.currency;
  if plan.price = 'list' then
    if (plan.device_seats > 0 and set_up.device_list_price is null) or (plan.work_seats > 0 and set_up.work_list_price is null) then
      raise exception 'no_list_price';
    end if;
    plan.device_price := coalesce(set_up.device_list_price, 0);
    plan.work_price := coalesce(set_up.work_list_price, 0);
    plan.discount_percent := case when yearly then set_up.yearly_discount_percent else 0 end;
  else
    perform app.need(plan.price = 'custom', 'price');
    perform app.need(plan.device_seats = 0 or typed ->> 'device_price' ~ '^[0-9]{1,8}(\.[0-9]{1,2})?$', 'device_price');
    perform app.need(plan.work_seats = 0 or typed ->> 'work_price' ~ '^[0-9]{1,8}(\.[0-9]{1,2})?$', 'work_price');
    plan.device_price := case when plan.device_seats > 0 then (typed ->> 'device_price')::numeric else 0 end;
    plan.work_price := case when plan.work_seats > 0 then (typed ->> 'work_price')::numeric else 0 end;
    plan.discount_percent := 0;
  end if;
  return plan;
end $function$;

create or replace function app.private_in(entry public.timer_entries, on_times tstzmultirange, known tstzmultirange, at timestamp with time zone)
 RETURNS tstzmultirange
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  found_now tstzmultirange := '{}';
  span record;
  pressed timestamptz[];
  told tstzmultirange;
  stops timestamptz;
  again timestamptz;
begin
  for span in
    with spans as materialized (
      select t.id, t.device_id, t.started_at, app.private_until(t) as until from public.private_time t
      where t.entity_id = entry.entity_id and t.person_id = entry.person_id and t.started_at > entry.started_at - interval '7 days'
        and t.started_at < coalesce(entry.ended_at, 'infinity') and coalesce(t.ended_at, 'infinity') > entry.started_at)
    select s.*, (select coalesce(range_agg(tstzrange(o.started_at, o.until)), '{}') from spans o where o.id <> s.id) as others
    from spans s
  loop
    -- One that was still on when the company let go of Monitoring: no device says any more when it ends. It lasted as long as the
    -- last look saw it.
    if span.until = 'infinity' and not app.has_bought(entry.entity_id, 'monitoring') then
      found_now := found_now + tstzmultirange(tstzrange(span.started_at, 'infinity')) * (
        select coalesce(range_agg(case when upper(k.part) = 'infinity'
          then tstzrange(lower(k.part), greatest(lower(k.part), entry.checked_at)) else k.part end), '{}') from unnest(known) k (part));
      continue;
    end if;
    pressed := array(select distinct p.moment from (select lower(r.part) as moment from unnest(on_times) r (part)
      union all select entry.resumed_at union all select unnest(entry.resumes)) p
      where p.moment > span.started_at and p.moment < span.until order by p.moment);
    found_now := found_now + tstzmultirange(tstzrange(span.started_at, coalesce(pressed[1], span.until)));
    continue when pressed = '{}';
    -- What an earlier look found out about this one: not what comes from another device, and nothing after that look.
    told := (select coalesce(range_agg(case when upper(k.part) = 'infinity'
        then tstzrange(lower(k.part), greatest(lower(k.part), entry.checked_at), '[]') else k.part end), '{}')
      from unnest(known) k (part)) - span.others;
    for n in 1 .. cardinality(pressed) loop
      stops := coalesce(pressed[n + 1], span.until);
      again := (select min(lower(k.part)) from unnest(told * tstzmultirange(tstzrange(pressed[n], stops))) k (part));
      if again is null and stops = 'infinity' and exists (select from public.devices p
        where p.id = span.device_id and p.last_seen_at > now() - interval '2 minutes') then
        again := greatest(at, pressed[n]);
      end if;
      if again is not null then
        found_now := found_now + tstzmultirange(tstzrange(again, stops));
      end if;
    end loop;
  end loop;
  return found_now;
end $function$;

create function app.private_now(person uuid)
 RETURNS TABLE(device text, since timestamp with time zone)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select p.number, t.started_at
  from app.devices_of(private_now.person) p
  cross join lateral (
    select s.* from public.private_time s
    where s.entity_id = p.entity_id and s.device_id = p.id and s.person_id = private_now.person
    order by s.started_at desc limit 1) t
  where p.last_seen_at > now() - interval '2 minutes' and app.private_until(t) = 'infinity'
    and app.has_bought(p.entity_id, 'monitoring');
$function$;
revoke all on function app.private_now(uuid) from public, anon, authenticated, service_role;

create or replace function app.private_until(span public.private_time)
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select coalesce(span.ended_at, least(
    (select m.minute_at from public.activity_minutes m where m.entity_id = span.entity_id and m.device_id = span.device_id
      and m.person_id is not distinct from span.person_id and m.minute_at > span.started_at and m.state <> 'private'
      order by m.minute_at limit 1),
    (select t.started_at from public.private_time t where t.entity_id = span.entity_id and t.device_id = span.device_id
      and t.started_at > span.started_at order by t.started_at limit 1)), 'infinity');
$function$;

create function app.raise_alert(device public.devices, type text, at timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  update public.alerts a set count = a.count + 1
    where a.id = (
      select b.id from public.alerts b
      where b.entity_id = device.entity_id and b.device_id = device.id and b.type = raise_alert.type and b.state <> 'resolved'
        and b.fired_at > at - interval '10 minutes' and b.fired_at < at + interval '10 minutes'
      order by b.fired_at desc limit 1);
  if not found then
    insert into public.alerts (entity_id, device_id, person_id, type, fired_at)
      values (device.entity_id, device.id, device.person_id, raise_alert.type, at);
  end if;
end $function$;
revoke all on function app.raise_alert(public.devices, text, timestamp with time zone) from public, anon, authenticated, service_role;

create or replace function app.raise_silent_devices(at timestamp with time zone)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  one record;
  problem text;
begin
  for one in select * from app.silent_devices(at) loop
    begin
      if one.rule_id is not null then
        perform app.fire_rule(r, p, one.person_id, at, jsonb_build_object('since', one.last_seen_at))
          from public.rules r, public.devices p where r.id = one.rule_id and p.id = one.id;
        continue;
      end if;
      insert into public.alerts (entity_id, device_id, person_id, type, fired_at, detail) values (one.entity_id, one.id, one.person_id, 'device_silent',
        at, jsonb_build_object('since', one.last_seen_at, 'limit', one.minutes));
    exception when others then
      problem := sqlstate || ' ' || left(sqlerrm, 150);
    end;
  end loop;
  return problem;
end $function$;

create function app.record_commands(device public.devices)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  account constant text := (select a.fingerprint from public.device_accounts a where a.id = device.signed_in_account_id);
  allowed boolean;
  last_end timestamptz;
  clip public.recordings;
begin
  if not exists (select from public.recordings r where r.entity_id = device.entity_id and r.device_id = device.id and r.rule_id is null and r.state = 'asked') then
    return '[]';
  end if;
  allowed := app.may_record(device) and account is not null;
  for clip in
    update public.recordings r set stopped_at = now()
      where r.entity_id = device.entity_id and r.device_id = device.id and r.rule_id is null and r.state = 'asked' and r.stopped_at is null and app.ends_at(r) > now()
        and not (allowed and app.is_of_clip(r, account, now()))
      returning r.*
  loop
    perform app.write_audit(device.entity_id, null, 'Recording', 'recording', clip.id, null, null,
      format('Stopped recording %s, because the person it was asked for can''t be recorded there now (%s)', device.number, clip.number));
  end loop;
  -- One clip at a time, so a second one begins when the first ends.
  last_end := (select max(app.ends_at(r)) from public.recordings r
    where r.entity_id = device.entity_id and r.device_id = device.id and r.rule_id is null and r.state = 'asked' and r.stopped_at is null);
  update public.recordings r set told_at = greatest(now(), last_end)
    where r.entity_id = device.entity_id and r.device_id = device.id and r.rule_id is null and r.state = 'asked' and r.told_at is null
      and r.asked_at > now() - interval '3 minutes' and allowed and app.is_of_clip(r, account, now());
  update public.recordings r set told_seconds = greatest(r.told_seconds, r.wanted_seconds)
    where r.entity_id = device.entity_id and r.device_id = device.id and r.rule_id is null and r.state = 'asked' and r.told_at is not null and r.stopped_at is null
      and app.ends_at(r) > now() and coalesce(r.told_seconds < r.wanted_seconds, true);
  return (select coalesce(jsonb_agg(jsonb_build_object('name', 'record', 'id', r.id, 'screen', r.screen_no,
      'seconds', r.wanted_seconds, 'stop', r.stopped_at is not null) order by r.asked_at, r.sequence), '[]')
    from public.recordings r where r.entity_id = device.entity_id and r.device_id = device.id and r.rule_id is null and r.state = 'asked'
      and case when r.stopped_at is null then app.ends_at(r) > now() else r.stopped_at > now() - interval '10 minutes' end);
end $function$;
revoke all on function app.record_commands(public.devices) from public, anon, authenticated, service_role;

create or replace function app.redo_today(customer uuid, people uuid[] DEFAULT NULL::uuid[])
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  insert into app.days_to_sum (entity_id, person_id, device_id, day)
    select d.entity_id, d.person_id, d.device_id, d.day from public.daily_summaries d
    where d.entity_id = customer and d.day >= (now() at time zone 'UTC')::date - 1 and (people is null or d.person_id = any (people))
    union
    select w.entity_id, w.person_id, w.device_id, w.day + n from app.days_to_sum w cross join generate_series(-1, 1) n
    where w.entity_id = customer and w.day >= (now() at time zone 'UTC')::date - 1 and (people is null or w.person_id = any (people));
$function$;

create or replace function app.report_alerts(me public.users, f app.report_filter, skip integer, most integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
begin
  return (
    with rights as materialized (
      select app.role_may(app.role_of(me.id), 'clients.view') as knows_rates, app.budget_project_ids(me) as projects
    ),
    mine as (
      select a.type, a.detail ->> 'rule' as rule, a.person_id, coalesce(p.location_id, u.home_location_id) as location_id, coalesce(p.area_id, u.area_id) as area_id,
        a.fired_at, coalesce(a.count, 1) as times
      from public.alerts a left join public.users u on u.id = a.person_id left join public.devices p on p.id = a.device_id, rights r
      where a.entity_id = me.entity_id and a.type <> all ((select app.gone_alert_types(me.entity_id))::text[])
        and a.fired_at > f.from_day::timestamptz - interval '1 day' and a.fired_at < f.to_day::timestamptz + interval '2 days'
        and coalesce(a.day, (a.fired_at at time zone coalesce(app.zone_of(a.person_id, a.device_id), f.zone))::date) between f.from_day and f.to_day
        and case when a.person_id is not null then a.person_id = any (f.anywhere) and a.person_id <> me.id
          when f.narrowed and not (f.only_project and a.type = 'over_budget') then false
          when a.device_id is not null then p.area_id = any (f.places) or (p.area_id is null and app.sees_all(me))
          else a.type = 'over_budget' and (a.detail ->> 'project_id')::uuid = any (r.projects)
            and (f.project_id is null or (a.detail ->> 'project_id')::uuid = f.project_id)
            and (r.knows_rates or a.detail ->> 'by' = 'hours') end
    ),
    found as materialized (
      select m.type, m.rule, m.person_id, m.location_id, m.area_id, sum(m.times) as times, max(m.fired_at) as latest,
        row_number() over (order by sum(m.times) desc, max(m.fired_at) desc, m.type, m.rule, m.person_id, m.area_id) as place
      from mine m where (f.location_id is null or m.location_id = f.location_id) and (f.area_id is null or m.area_id = f.area_id)
      group by m.type, m.rule, m.person_id, m.location_id, m.area_id
    )
    select jsonb_build_object('found', (select count(*) from found), 'rows', (
      select coalesce(jsonb_agg(jsonb_build_object('type', o.type, 'rule', o.rule, 'person', app.full_name(u), 'number', u.user_number, 'location', l.name,
        'area', a.name, 'times', o.times, 'latest', o.latest, 'zone', coalesce(l.time_zone, f.zone)) order by o.place), '[]')
      from found o left join public.users u on u.id = o.person_id left join public.locations l on l.id = o.location_id
      left join public.areas a on a.id = o.area_id where o.place > skip and o.place <= skip + most)));
end $function$;

create or replace function app.report_days(me public.users, f app.report_filter, skip integer, most integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
begin
  return (
    with seen as (select app.people_seen_by(me.id) as people),
    found as materialized (
      select n.day::date as day, d.first_at, d.last_at, d.worked_min, d.productive_min, d.state, l.time_zone,
        case when d.first_at is not null then case when d.is_late then 'late' when d.is_late is null then 'worked' else 'on_time' end
          when d.private_min > 0 then 'private' when d.state = 'no_data' then 'no_data' else 'missing' end as status,
        row_number() over (order by n.day desc) as place
      from public.users u join public.locations l on l.id = u.home_location_id
      cross join generate_series(f.from_day, f.to_day, interval '1 day') n (day)
      left join public.daily_summaries d on d.entity_id = me.entity_id and d.person_id = u.id and d.day = n.day::date
      where u.id = any (f.people) and u.is_monitored and (d.first_at is not null or d.private_min > 0 or d.state = 'no_data'
        -- Missing: they had a device, the day is over, and others did work, so it wasn't a holiday.
        or (n.day::date < (now() at time zone l.time_zone)::date
          and exists (select from public.device_assignments a where a.entity_id = me.entity_id and a.person_id = u.id
            and a.starts_at < (n.day + interval '1 day')::timestamp at time zone l.time_zone
            and coalesce(a.ends_at > n.day::timestamp at time zone l.time_zone, true))
          and exists (select from public.daily_summaries o, seen s where o.entity_id = me.entity_id and o.day = n.day::date
            and o.person_id = any (s.people) and o.first_at is not null)))
    )
    select jsonb_build_object('found', (select count(*) from found), 'rows', (
      select coalesce(jsonb_agg(jsonb_build_object('day', o.day, 'first', o.first_at, 'last', o.last_at, 'zone', o.time_zone, 'status', o.status,
        'worked', case when o.first_at is not null then o.worked_min end,
        'productive', case when o.first_at is not null then o.productive_min end) order by o.place), '[]')
      from found o where o.place > skip and o.place <= skip + most)));
end $function$;

create or replace function app.report_live(me public.users, f app.report_filter, skip integer, most integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
begin
  return (
    with found as materialized (
      select v.id, coalesce(l.time_zone, f.zone) as zone, row_number() over (order by v.started_at desc, v.id) as place
      from public.live_view_sessions v left join public.locations l on l.id = v.location_id
      where v.entity_id = me.entity_id and v.created_at <= f.known_by
        and case when v.person_id is null then v.area_id = any (f.places) else v.person_id = any (f.anywhere) end
        and (f.location_id is null or v.location_id = f.location_id) and (f.area_id is null or v.area_id = f.area_id)
        and v.started_at > f.from_day::timestamptz - interval '1 day' and v.started_at < f.to_day::timestamptz + interval '2 days'
        and (v.started_at at time zone coalesce(l.time_zone, f.zone))::date between f.from_day and f.to_day
    )
    select jsonb_build_object('found', (select count(*) from found), 'rows', (
      select coalesce(jsonb_agg(jsonb_build_object('at', v.started_at, 'zone', o.zone, 'viewer', app.full_name(w), 'person', app.full_name(u),
        'number', u.user_number, 'device', p.number, 'kind', v.kind, 'seconds', case when v.ended_at is not null then
          round(extract(epoch from v.ended_at - v.started_at)) end) order by o.place), '[]')
      from found o join lateral (select x.* from public.live_view_sessions x where x.id = o.id limit 1) v on true
      join public.users w on w.id = v.viewer_id
      join public.devices p on p.id = v.device_id left join public.users u on u.id = v.person_id
      where o.place > skip and o.place <= skip + most)));
end $function$;

create or replace function app.report_devices(me public.users, f app.report_filter, skip integer, most integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
begin
  return (
    with found as materialized (
      select p.id, row_number() over (order by p.sequence) as place from public.devices p
      where p.entity_id = me.entity_id and p.removed_at is null
        and case when p.person_id is not null then p.person_id = any (f.anywhere)
          else p.area_id = any (f.places) or (p.area_id is null and not f.narrowed and app.sees_all(me))
            or exists (select from public.device_accounts a where a.entity_id = me.entity_id and a.device_id = p.id and a.person_id = any (f.anywhere)) end
        and (f.location_id is null or p.location_id = f.location_id) and (f.area_id is null or p.area_id = f.area_id)
    )
    select jsonb_build_object('found', (select count(*) from found), 'rows', (
      select coalesce(jsonb_agg(jsonb_build_object('device', p.number, 'windows_name', p.windows_name,
        'form', h.form, 'use', p.device_use, 'person', app.full_name(u),
        'location', l.name, 'area', a.name, 'seat', p.seat_state, 'version', p.program_version, 'last_seen_at', p.last_seen_at,
        'zone', coalesce(l.time_zone, f.zone), 'windows', coalesce(h.windows, p.windows_version), 'make', h.make, 'model', h.model,
        'processor', h.processor, 'memory_mb', h.memory_mb, 'disks', h.disks) order by o.place), '[]')
      from found o join public.devices p on p.id = o.id left join public.users u on u.id = p.person_id
      left join public.locations l on l.id = p.location_id left join public.areas a on a.id = p.area_id
      left join lateral (select h.* from public.device_hardware h where h.entity_id = me.entity_id and h.device_id = p.id order by h.seen_from desc, h.id limit 1) h on true
      where o.place > skip and o.place <= skip + most)));
end $function$;

create or replace function app.report_prints(me public.users, f app.report_filter, skip integer, most integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
begin
  return (
    with found as materialized (
      select j.id, coalesce(l.time_zone, f.zone) as zone, row_number() over (order by j.printed_at desc, j.id) as place
      from public.print_jobs j left join public.locations l on l.id = j.location_id
      where j.entity_id = me.entity_id and j.created_at <= f.known_by and j.printed_at > (select app.kept_from('log'))
        and case when j.person_id is null then j.area_id = any (f.places) else j.person_id = any (f.anywhere) end
        and (f.location_id is null or j.location_id = f.location_id) and (f.area_id is null or j.area_id = f.area_id)
        and j.printed_at > f.from_day::timestamptz - interval '1 day' and j.printed_at < f.to_day::timestamptz + interval '2 days'
        and (j.printed_at at time zone coalesce(l.time_zone, f.zone))::date between f.from_day and f.to_day
    )
    select jsonb_build_object('found', (select count(*) from found), 'rows', (
      select coalesce(jsonb_agg(jsonb_build_object('at', j.printed_at, 'zone', o.zone, 'person', app.full_name(u), 'number', u.user_number,
        'device', p.number, 'document', j.document, 'printer', j.printer, 'pages', j.pages, 'copies', j.copies) order by o.place), '[]')
      from found o join lateral (select x.* from public.print_jobs x where x.id = o.id limit 1) j on true
      join public.devices p on p.id = j.device_id left join public.users u on u.id = j.person_id
      where o.place > skip and o.place <= skip + most)));
end $function$;

create or replace function app.report_usb(me public.users, f app.report_filter, skip integer, most integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
begin
  return (
    with rights as materialized (select app.role_may(app.role_of(me.id), 'screen_text.view') as scans),
    mine as (
      select e.id, 'usb' as kind, e.happened_at, e.person_id, e.location_id, e.area_id from public.usb_events e
      where e.entity_id = me.entity_id and e.created_at <= f.known_by and e.happened_at > (select app.kept_from('log'))
        and e.happened_at > f.from_day::timestamptz - interval '1 day' and e.happened_at < f.to_day::timestamptz + interval '2 days'
      union all
      select e.id, 'scan', e.happened_at, e.person_id, e.location_id, e.area_id from public.scan_events e, rights r
      where r.scans and e.entity_id = me.entity_id and e.created_at <= f.known_by and e.happened_at > (select app.kept_from('log'))
        and e.happened_at > f.from_day::timestamptz - interval '1 day' and e.happened_at < f.to_day::timestamptz + interval '2 days'
    ),
    found as materialized (
      select m.id, m.kind, coalesce(l.time_zone, f.zone) as zone, row_number() over (order by m.happened_at desc, m.id) as place
      from mine m left join public.locations l on l.id = m.location_id
      where case when m.person_id is null then m.area_id = any (f.places) else m.person_id = any (f.anywhere) end
        and (f.location_id is null or m.location_id = f.location_id) and (f.area_id is null or m.area_id = f.area_id)
        and (m.happened_at at time zone coalesce(l.time_zone, f.zone))::date between f.from_day and f.to_day
    )
    select jsonb_build_object('found', (select count(*) from found), 'scans', (select r.scans from rights r), 'rows', (
      select coalesce(jsonb_agg(jsonb_build_object('at', coalesce(b.happened_at, c.happened_at), 'zone', o.zone, 'kind', o.kind,
        'person', app.full_name(u), 'number', u.user_number, 'device', p.number, 'usb_device', coalesce(b.usb_device, c.scanner),
        'event', case when b.id is not null then case when b.is_plugged_in then 'plugged_in' else 'removed' end end,
        'file', c.file_name) order by o.place), '[]')
      from found o
      left join lateral (select x.* from public.usb_events x where o.kind = 'usb' and x.id = o.id limit 1) b on true
      left join lateral (select x.* from public.scan_events x where o.kind = 'scan' and x.id = o.id limit 1) c on true
      join public.devices p on p.id = coalesce(b.device_id, c.device_id) left join public.users u on u.id = coalesce(b.person_id, c.person_id)
      where o.place > skip and o.place <= skip + most)));
end $function$;

create or replace function app.reports_of(me public.users)
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  role constant public.roles := app.role_of(me.id);
  works constant boolean := (app.work_person(me.id)).id is not null;
  monitors constant boolean := app.role_may(role, 'monitoring.view');
begin
  if me.status is distinct from 'active' or not app.role_may(role, 'reports.view') then
    return '{}';
  end if;
  return array(select r.name from (values
    (1, 'attendance', monitors),
    (2, 'worked', monitors),
    (3, 'productivity', monitors),
    (4, 'apps', monitors),
    (5, 'input', monitors),
    (6, 'alerts', app.role_may(role, 'alerts.view')),
    (7, 'tasktime', works),
    (8, 'recon', works and app.role_may(role, 'checks.view')),
    (9, 'timesheets', works),
    (10, 'estimates', works),
    (11, 'budgets', works and app.role_may(role, 'budgets.view')),
    (12, 'targets', monitors),
    (13, 'completion', works or (monitors and app.has_bought(me.entity_id, 'work'))),
    (14, 'prints', monitors),
    (15, 'usb', monitors),
    (16, 'live', app.role_may(role, 'audit.view') and app.has_bought(me.entity_id, 'monitoring')),
    (17, 'private', monitors),
    (18, 'devices', monitors and app.role_may(role, 'devices.view'))) r (place, name, opens)
    where r.opens order by r.place);
end $function$;

create or replace function app.request_words(asked public.seat_requests)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select format('%s: %s device seats, %s Work seats', asked.number, asked.device_seats, asked.work_seats);
$function$;

create function app.retire_device(device public.devices)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  update public.device_accounts a set person_id = null where a.device_id = device.id and a.person_id is not null;
  update public.devices p set seat_state = 'unassigned', device_use = null, ownership = null, person_id = null, location_id = null,
      area_id = null, signed_in_account_id = null, unsent_since = null, removed_at = coalesce(p.removed_at, now())
    where p.id = device.id;
  -- Or an update would count it as a device that went silent.
  delete from app.rollout_devices c where c.device_id = device.id;
end $function$;
revoke all on function app.retire_device(public.devices) from public, anon, authenticated, service_role;

create function app.rule_commands(device public.devices)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('name', 'rule', 'id', o.sent_id, 'type', o.type, 'do', o.part) order by o.created_at, o.id), '[]')
  from (
    select distinct on (f.alert_id) f.id, f.sent_id, f.created_at, f.fired_at, r.type, d.part
    from public.rule_fires f join public.rules r on r.id = f.rule_id and r.deleted_at is null and r.is_on
    cross join lateral (select app.rule_do(r, not (app.capture_for(device, f.person_id)).shots_off, app.has_my_day(f.person_id)) as part) d
    where f.entity_id = device.entity_id and f.device_id = device.id and f.for_device and f.created_at > now() - interval '10 minutes' and d.part <> '{}'
      and app.may_record(device) and app.is_still_there(device.id, app.account_in(device), now(), f.person_id, f.area_id)
    order by f.alert_id, f.created_at, f.id) o
  -- A day that is judged late began long before.
  where o.fired_at > now() - interval '1 day';
$function$;
revoke all on function app.rule_commands(public.devices) from public, anon, authenticated, service_role;

create or replace function app.rule_for_device(rule public.rules, pictures boolean, shows boolean, hours jsonb, zone text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object('id', rule.id, 'type', rule.type)
    || case rule.type
      when 'web' then jsonb_build_object('minutes', rule.trigger -> 'minutes') || app.target_for_device(rule.trigger ->> 'what')
      when 'word' then jsonb_strip_nulls(jsonb_build_object('words', rule.trigger ->> 'what', 'in', (
        select jsonb_agg(app.target_for_device(app.typed_target(p.name)) order by p.place)
        from regexp_split_to_table(rule.trigger ->> 'apps', ',') with ordinality p (name, place) where trim(p.name) <> '')))
      when 'clip' then jsonb_build_object('words', rule.trigger ->> 'what')
      else rule.trigger end
    || jsonb_strip_nulls(jsonb_build_object(
      'during', case when rule.conditions ? 'shift' then hours end,
      'outside', case when rule.conditions ? 'off_shift' then hours end,
      'days', rule.conditions -> 'days',
      'zone', case when rule.type = 'hours' or rule.conditions ?| '{shift,off_shift,days}'
        -- What is blocked after some minutes opens again at midnight.
        or (rule.actions ? 'block' and rule.trigger ->> 'minutes' <> '0') then zone end,
      'until', case when rule.valid_until is not null then
        (rule.valid_until + 1)::timestamp at time zone (select e.time_zone from public.entities e where e.id = rule.entity_id) end,
      'noTimer', case when rule.conditions ? 'no_timer' then true end,
      'whenApp', case when rule.conditions ? 'app' then app.target_for_device(app.typed_target(rule.conditions ->> 'app')) end))
    || jsonb_build_object('do', app.rule_do(rule, pictures, shows));
$function$;

create function app.rule_holds(rule public.rules, device uuid, person uuid, at timestamp with time zone, day date DEFAULT NULL::date)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  here constant timestamp := at at time zone coalesce(app.zone_of(person, device), 'Asia/Kolkata');
  works boolean;
  front public.app_usage;
begin
  if rule.conditions ?| '{shift,off_shift}' then
    works := exists (select from jsonb_array_elements(app.working_hours(person)) h
      where h -> 'days' @> to_jsonb(extract(isodow from here)::int) and app.in_hours(here::time, (h ->> 'from')::time, (h ->> 'to')::time));
    if works <> (rule.conditions ? 'shift') then
      return false;
    end if;
  end if;
  if rule.conditions ? 'days' and not rule.conditions -> 'days' @> to_jsonb(extract(isodow from coalesce(day, here::date))::int) then
    return false;
  end if;
  if rule.conditions ? 'no_timer' and app.timer_runs(person) then
    return false;
  end if;
  if rule.conditions ? 'app' then
    -- What was in front last. A device sends that every 5 minutes.
    select a.* into front from public.app_usage a where a.entity_id = rule.entity_id and a.device_id = device and a.started_at <= at
      and a.started_at > at - interval '1 day' and a.ended_at > at - interval '10 minutes' order by a.started_at desc limit 1;
    return front.id is not null and app.is_target(app.typed_target(rule.conditions ->> 'app'), front.app_name, front.site_host);
  end if;
  return true;
end $function$;
revoke all on function app.rule_holds(public.rules, uuid, uuid, timestamp with time zone, date) from public, anon, authenticated, service_role;

create or replace function app.rule_message_facts(alert public.alerts)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select app.alert_facts(alert) || jsonb_strip_nulls(jsonb_build_object('own_event', 'rule.' || (alert.detail ->> 'number'),
      'display_name', u.preferred_name, 'employee_id', u.employee_id,
      'manager', (select app.full_name(m) from public.users m where m.id = u.reporting_manager_id and m.status = 'active'),
      'location', (select l.name from public.locations l where l.id = coalesce(u.home_location_id, p.location_id)),
      'area', (select a.name from public.areas a where a.id = coalesce(u.area_id, p.area_id))))
  from (select) one left join public.users u on u.id = alert.person_id left join public.devices p on p.id = alert.device_id;
$function$;

create function app.rules_about(device public.devices, person uuid, only_rule uuid DEFAULT NULL::uuid)
 RETURNS SETOF public.rules
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  who public.users;
  place public.areas;
  teams uuid[];
  -- The Areas here that have the same name in another place.
  namesakes uuid[];
begin
  if person is not null then
    select u.* into who from public.users u where u.id = person;
    if not who.is_monitored or who.status = 'deactivated' then
      return;
    end if;
    teams := array(select m.team_id from public.team_members m where m.entity_id = device.entity_id and m.user_id = person);
  end if;
  select a.* into place from public.areas a where a.id = case when person is not null then who.area_id else device.area_id end;
  namesakes := array(select a.id from public.areas a where a.entity_id = device.entity_id and lower(a.name) = lower(place.name));
  return query
    with items as (
      select i.scope_set_id, i.side from public.scope_items i where i.entity_id = device.entity_id and case i.kind
        when 'all' then place.id is not null
        when 'location' then i.target_id = place.location_id
        when 'area' then i.target_id = place.id
        when 'same_area' then place.location_id = any (i.location_ids) and i.target_id = any (namesakes)
        when 'person' then i.target_id = person
        when 'team' then i.target_id = any (teams) end)
    select r.* from public.rules r where r.entity_id = device.entity_id and coalesce(r.id = only_rule, true)
      and (person is not null or device.device_use = 'shared' or r.type in ('signin', 'tamper'))
      and not coalesce(not r.conditions -> 'device_use' ? device.device_use, false) and not coalesce(not r.conditions -> 'ownership' ? device.ownership, false)
      and exists (select from items i where i.scope_set_id = r.scope_set_id and i.side = 'include')
      and not exists (select from items i where i.scope_set_id = r.scope_set_id and i.side = 'exclude');
end $function$;
revoke all on function app.rules_about(public.devices, uuid, uuid) from public, anon, authenticated, service_role;

create function app.rules_over(device public.devices, person uuid)
 RETURNS SETOF public.rules
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select r.* from app.rules_about(device, person) r where r.deleted_at is null and r.is_on and app.rule_state(r) = 'active' order by r.sequence;
$function$;
revoke all on function app.rules_over(public.devices, uuid) from public, anon, authenticated, service_role;

create function app.save_apps(device public.devices, apps jsonb)
 RETURNS uuid[]
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  -- One change of app every 3 seconds for 8 hours. Without a limit, a copied key could keep the summaries job busy.
  most_a_day constant int := 10000;
  refused uuid[];
  spans jsonb;
  span record;
begin
  with fitting as (
    select (a ->> 'id')::uuid as id, v.*, c.*, coalesce(a -> 'privateWindow' = 'true', false) as private
    from jsonb_array_elements(apps) a
    cross join lateral (select app.moment(a, 'from') as started_at, app.moment(a, 'to') as ended_at,
      app.short_text(a, 'app') as app_name, left(trim(a ->> 'title'), 300) as title,
      trim(a ->> 'address') as address, app.site_of(trim(a ->> 'address')) as site) v
    left join lateral app.credit(device.id, a ->> 'account', v.started_at) c
      on v.app_name is not null and v.started_at > now() - interval '10 days' and v.ended_at > v.started_at
        and v.ended_at <= v.started_at + interval '1 hour' and v.ended_at <= now()
  ),
  numbered as (
    select f.*, date_trunc('day', f.started_at) as day,
      row_number() over (partition by f.location_id is null, date_trunc('day', f.started_at) order by f.started_at, f.id) as place
    from fitting f
  ),
  before as materialized (
    select d.day, (select count(*) from public.app_usage u where u.entity_id = device.entity_id and u.device_id = device.id
      and u.started_at >= d.day and u.started_at < d.day + interval '1 day') as pieces
    from (select distinct n.day from numbered n where n.location_id is not null) d
  ),
  sent as materialized (
    select n.*, coalesce(n.location_id is not null and n.place + b.pieces <= most_a_day, false) as fits
    from numbered n left join before b on b.day = n.day
  ),
  saved as (
    insert into public.app_usage (entity_id, device_id, id, person_id, location_id, area_id, started_at, ended_at, app_name,
        window_title, site_host, site_address, is_private_window)
      select device.entity_id, device.id, s.id, s.person_id, s.location_id, s.area_id, s.started_at, s.ended_at, s.app_name,
        -- A private window is known by its app, and by its site if Windows tells (01-prd.md C2). Its title stays out.
        case when not s.private then nullif(s.title, '') end, s.site,
        -- A name and password written into an address never stay.
        case when s.site is not null then left(regexp_replace(s.address, '^(https?://)[^/?#]*@', '\1', 'i'), 2000) end,
        s.private
      from sent s where s.fits
      on conflict do nothing returning person_id, started_at, ended_at
  )
  select (select array_agg(s.id) from sent s where not s.fits),
    (select jsonb_agg(g) from (select person_id, min(started_at) as first_at, max(ended_at) as last_at
      from saved group by person_id) g)
    into refused, spans;

  for span in select * from jsonb_to_recordset(spans) as s (person_id uuid, first_at timestamptz, last_at timestamptz) loop
    perform app.note_days(device, span.person_id, span.first_at, span.last_at);
  end loop;
  return coalesce(refused, '{}');
end $function$;
revoke all on function app.save_apps(public.devices, jsonb) from public, anon, authenticated, service_role;

create function app.save_ends(device public.devices, logs jsonb)
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  update public.network_events e set ended_at = greatest(e.started_at, app.outside_private(device, t.until))
    from jsonb_array_elements(coalesce(nullif(logs -> 'network', 'null'), '[]')) n
    cross join lateral (select app.end_of(n) as until) t
    where e.entity_id = device.entity_id and e.device_id = device.id and e.sent_id = (n ->> 'id')::uuid and e.ended_at is null
      and t.until >= e.started_at;
  update public.private_time e set ended_at = t.until
    from jsonb_array_elements(coalesce(nullif(logs -> 'privateTimes', 'null'), '[]')) n
    cross join lateral (select app.end_of(n) as until) t
    where e.entity_id = device.entity_id and e.device_id = device.id and e.sent_id = (n ->> 'id')::uuid and e.ended_at is null
      and t.until >= e.started_at;
$function$;
revoke all on function app.save_ends(public.devices, jsonb) from public, anon, authenticated, service_role;

create function app.save_events(device public.devices, events jsonb)
 RETURNS uuid[]
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  event record;
  is_new boolean;
  refused uuid[] := '{}';
begin
  -- A copied key can't fill the database. A device keeps its events and tries again later.
  if (select count(*) >= 1000 from public.device_events e
    where e.entity_id = device.entity_id and e.device_id = device.id and e.created_at > now() - interval '1 hour')
  then
    raise exception 'limit_reached';
  end if;
  for event in
    select (e ->> 'id')::uuid as id, e ->> 'kind' as kind,
      app.moment(e, 'at') as at, coalesce(e ->> 'how', 'stopped') as how
    from jsonb_array_elements(events) e order by at
  loop
    if event.kind is distinct from 'tamper' or event.at is null or event.how not in ('stopped', 'blocked') then
      refused := refused || event.id;
      continue;
    end if;
    event.at := least(event.at, now());
    -- A device doesn't hold a stop for this long, so its clock was wrong. The stop still happened.
    if event.at < now() - interval '30 days' then
      event.at := now();
    end if;
    insert into public.device_events (entity_id, device_id, id, kind, happened_at)
      values (device.entity_id, device.id, event.id, event.kind, event.at) on conflict do nothing
      returning true into is_new;
    if is_new then
      perform app.raise_alert(device, 'tamper', event.at);
      perform app.fire_rules(device, 'tamper', event.at, '{}', event.how);
    end if;
  end loop;
  return refused;
end $function$;
revoke all on function app.save_events(public.devices, jsonb) from public, anon, authenticated, service_role;

create function app.save_fires(device public.devices, logs jsonb)
 RETURNS uuid[]
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  fires constant jsonb := coalesce(nullif(logs -> 'ruleFires', 'null'), '[]');
  answers constant jsonb := coalesce(nullif(logs -> 'ruleAnswers', 'null'), '[]');
  near constant text := nullif(left(trim(logs ->> 'place'), 120), '');
  item record;
  who record;
  rule public.rules;
  there public.devices;
  refused uuid[] := '{}';
  blocked text;
begin
  perform app.check_list(fires, 100, true);
  perform app.check_list(answers, 100, true);
  -- A copied key can't fill the database. A device keeps them and tries again later.
  if jsonb_array_length(fires) > 0 and (select count(*) >= 300 from public.rule_fires f where f.entity_id = device.entity_id and f.device_id = device.id
      and not f.for_device and f.fired_at > now() - interval '11 days' and f.created_at > now() - interval '1 hour') then
    raise exception 'limit_reached';
  end if;
  for item in select distinct on (f ->> 'rule', v.at, v.id) v.*, f ->> 'rule' as rule, f ->> 'account' as account, app.short_text(f, 'what') as what, f ->> 'block' as block
      from jsonb_array_elements(fires) f
      cross join lateral (select (f ->> 'id')::uuid as id, least(app.moment(f, 'at'), now()) as at, app.moment(f, 'at') as said_at) v
      order by f ->> 'rule', v.at, v.id loop
    continue when exists (select from public.rule_fires f where f.entity_id = device.entity_id and f.device_id = device.id and f.sent_id = item.id);
    rule := null;
    if pg_input_is_valid(item.rule, 'uuid') then
      select r.* into rule from public.rules r where r.entity_id = device.entity_id and r.id = item.rule::uuid and coalesce(r.deleted_at > item.at, true);
    end if;
    select * into who from app.credit(device.id, item.account, item.at);
    there := device;
    there.location_id := who.location_id;
    there.area_id := who.area_id;
    if rule.id is null or who.location_id is null or not coalesce(item.said_at < now() + interval '10 minutes' and item.at > now() - interval '10 days', false)
      or not app.is_for_device(rule, device) or not app.may_record(device) or app.is_private(device.id, device.entity_id, item.at)
      or (rule.type = 'clip' and item.at < (select e.clipboard_since from public.entities e where e.id = device.entity_id))
      or item.at < rule.created_at or (not rule.is_on and item.at >= rule.changed_at)
      -- It follows its settings, so what changed since isn't its fault.
      or (item.at >= rule.active_since and not (coalesce(item.at < (rule.valid_until + 1)::timestamp
          at time zone (select e.time_zone from public.entities e where e.id = device.entity_id), true) and app.covers(rule, device, who.person_id)))
    then
      refused := refused || item.id;
      continue;
    end if;
    -- What the device says of a block counts for as long as it may not have heard that the rule changed.
    blocked := case when rule.type = 'web' and (rule.actions ? 'block' or item.at < rule.changed_at) and (item.block in ('done', 'again', 'failed')
      or (item.block = 'unseen' and app.target_for_device(rule.trigger ->> 'what') ? 'sites')) then item.block end;
    -- A program that doesn't say so didn't block it.
    if blocked is null and rule.actions ? 'block' and item.at >= rule.changed_at then
      blocked := 'failed';
    end if;
    perform app.fire_rule(rule, there, who.person_id, item.at, jsonb_build_object('block', blocked, 'what', case
      when rule.type = 'usb' then item.what
      -- The name of a browser or a VPN. An address or the title of a page has no place in it.
      when blocked = 'unseen' then case when char_length(item.what) <= 60 and item.what !~* '[/@:]|[a-z0-9-]\.[a-z]{2,}' then item.what end
      -- The site that it was, when it is one that the rule names. A title of a page never gets here.
      when rule.type = 'web' and app.is_target(rule.trigger ->> 'what', item.what, lower(item.what)) then item.what end), null, item.id);
  end loop;

  for item in select (a ->> 'id')::uuid as id, a ->> 'fire' as fire, app.shown_to(device, a ->> 'account', now()) as person,
      nullif(left(trim(a ->> 'note'), 200), '') as note from jsonb_array_elements(answers) a loop
    update public.alerts a set detail = a.detail || jsonb_strip_nulls(jsonb_build_object('for_work', true, 'work_note', item.note))
      from public.rule_fires f where f.entity_id = device.entity_id and f.device_id = device.id and f.sent_id::text = item.fire and f.person_id = item.person
        and a.entity_id = f.entity_id and a.id = f.alert_id;
    if not found then
      refused := refused || item.id;
    end if;
  end loop;

  if near is not null then
    with wanted as (
      update public.rule_fires f set place_wanted = false where f.entity_id = device.entity_id and f.device_id = device.id and f.place_wanted
        and f.fired_at > now() - interval '1 day' returning f.*)
    insert into public.location_snapshots (entity_id, device_id, person_id, location_id, area_id, happened_at, place)
      select distinct on (w.person_id) w.entity_id, w.device_id, w.person_id, w.location_id, w.area_id, w.fired_at, near
      from wanted w join public.entities e on e.id = w.entity_id
      -- Where it is now says little about an hour ago.
      where w.fired_at > now() - interval '15 minutes' and e.location_since <= w.fired_at order by w.person_id, w.fired_at desc;
  end if;
  return refused;
end $function$;
revoke all on function app.save_fires(public.devices, jsonb) from public, anon, authenticated, service_role;

create function app.save_hardware(device public.devices, sent jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  newest public.device_hardware;
  now_is public.device_hardware;
begin
  if app.short_text(sent, 'windows') is null or device.seat_state <> 'ok' then
    return;
  end if;
  now_is.windows := app.short_text(sent, 'windows');
  if device.ownership = 'company' then
    now_is.form := (select f from unnest('{desktop,mini,all_in_one,laptop,tablet,server,virtual}'::text[]) f where f = sent ->> 'form');
    now_is.uuid := (select u from upper(sent ->> 'uuid') u where u ~ '^[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$'
      -- A maker that gave it none fills in one digit all over.
      and u !~ '^([0-9A-F])(\1|-)*$');
    now_is.make := app.short_text(sent, 'make');
    now_is.model := app.short_text(sent, 'model');
    now_is.processor := app.short_text(sent, 'processor');
    now_is.memory_mb := app.whole_number(sent, 'memoryMb');
    now_is.graphics := app.short_text(sent, 'graphics');
    now_is.disks := (select jsonb_agg(jsonb_build_object('gb', app.whole_number(d, 'gb'), 'kind', app.short_text(d, 'kind')))
      from jsonb_path_query(sent, 'lax $.disks[0 to 15]') d where jsonb_typeof(d) = 'object');
    now_is.displays := (select jsonb_agg(jsonb_build_object('inches', app.whole_number(d, 'inches'),
        'width', app.whole_number(d, 'width'), 'height', app.whole_number(d, 'height')))
      from jsonb_path_query(sent, 'lax $.displays[0 to 15]') d where jsonb_typeof(d) = 'object');
  end if;
  select * into newest from public.device_hardware h where h.entity_id = device.entity_id and h.device_id = device.id
    order by h.seen_from desc, h.id limit 1;
  -- A program that has learned to tell more of a device hasn't seen a change of the device.
  if newest.id is not null and newest.make is not distinct from now_is.make and newest.model is not distinct from now_is.model then
    -- Nor is it one when it once can't tell what it told before.
    now_is.form := coalesce(now_is.form, newest.form);
    now_is.uuid := coalesce(now_is.uuid, newest.uuid);
    newest.form := coalesce(newest.form, now_is.form);
    newest.uuid := coalesce(newest.uuid, now_is.uuid);
    update public.device_hardware h set form = newest.form, uuid = newest.uuid
      where h.id = newest.id and (h.form, h.uuid) is distinct from (newest.form, newest.uuid);
  end if;
  if (newest.windows, newest.form, newest.uuid, newest.make, newest.model, newest.processor, newest.memory_mb, newest.graphics, newest.disks, newest.displays)
    is distinct from (now_is.windows, now_is.form, now_is.uuid, now_is.make, now_is.model, now_is.processor, now_is.memory_mb, now_is.graphics, now_is.disks,
      now_is.displays)
    -- A copied key can't fill the table.
    and (select count(*) < 20 from public.device_hardware h where h.entity_id = device.entity_id and h.device_id = device.id
      and h.created_at > now() - interval '1 day')
  then
    insert into public.device_hardware (entity_id, device_id, seen_from, windows, form, uuid, make, model, processor, memory_mb, disks, graphics, displays)
      values (device.entity_id, device.id, clock_timestamp(), now_is.windows, now_is.form, now_is.uuid, now_is.make, now_is.model, now_is.processor,
        now_is.memory_mb, now_is.disks, now_is.graphics, now_is.displays);
  end if;
  perform app.know_machine(device, sent -> 'identity');
end $function$;
revoke all on function app.save_hardware(public.devices, jsonb) from public, anon, authenticated, service_role;

create function app.save_logs(device public.devices, logs jsonb)
 RETURNS uuid[]
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  kinds constant text[] := '{usb,scans,clipboard,network,signIns,privateTimes}';
  clipboard_since constant timestamptz := (select e.clipboard_since from public.entities e where e.id = device.entity_id);
  kind text;
  refused uuid[];
  others uuid[];
  tries timestamptz[];
  at timestamptz;
begin
  foreach kind in array kinds loop
    perform app.check_list(coalesce(nullif(logs -> kind, 'null'), '[]'), 500, true);
  end loop;
  if not exists (select from unnest(kinds) k where jsonb_array_length(coalesce(nullif(logs -> k, 'null'), '[]')) > 0) then
    return '{}';
  end if;
  -- A copied key can't fill the database. A device keeps them and tries again later.
  if (select count(*) >= 2000 from (
      select e.created_at, e.happened_at as moment, e.entity_id, e.device_id from public.usb_events e
      union all select e.created_at, e.happened_at, e.entity_id, e.device_id from public.scan_events e
      union all select e.created_at, e.happened_at, e.entity_id, e.device_id from public.clipboard_events e
      union all select e.created_at, e.started_at, e.entity_id, e.device_id from public.network_events e
      union all select e.created_at, e.happened_at, e.entity_id, e.device_id from public.failed_signins e
      union all select e.created_at, e.started_at, e.entity_id, e.device_id from public.private_time e) s
    where s.entity_id = device.entity_id and s.device_id = device.id and s.moment > now() - interval '11 days'
      and s.created_at > now() - interval '1 hour')
  then
    raise exception 'limit_reached';
  end if;
  perform app.save_ends(device, logs);
  -- Private time first: it says what else may stay.
  with began as (
    insert into public.private_time (entity_id, device_id, sent_id, person_id, location_id, area_id, started_at, ended_at)
      select distinct on (v.id) device.entity_id, device.id, v.id, c.person_id, c.location_id, c.area_id, v.at, v.until
      from jsonb_array_elements(coalesce(nullif(logs -> 'privateTimes', 'null'), '[]')) i (item)
      cross join lateral (select (i.item ->> 'id')::uuid as id, app.moment(i.item, 'from') as at, app.end_of(i.item) as until) v
      join lateral app.credit(device.id, i.item ->> 'account', v.at) c on c.location_id is not null
      where v.at <= now() and v.at > now() - interval '10 days' and coalesce(v.until >= v.at, true)
      order by v.id, v.until on conflict do nothing returning sent_id)
  select array_agg((n ->> 'id')::uuid) into refused
    from jsonb_array_elements(coalesce(nullif(logs -> 'privateTimes', 'null'), '[]')) n
    where not exists (select from began b where b.sent_id = (n ->> 'id')::uuid)
      and not exists (select from public.private_time e where e.entity_id = device.entity_id and e.device_id = device.id
        and e.sent_id = (n ->> 'id')::uuid);
  perform app.drop_private_between(device, (select range_agg(tstzrange(t.started_at, t.ended_at)) from public.private_time t
    where t.entity_id = device.entity_id and t.device_id = device.id and t.ended_at > t.started_at
      and t.sent_id in (select (n ->> 'id')::uuid from jsonb_array_elements(coalesce(nullif(logs -> 'privateTimes', 'null'), '[]')) n)));

  with sent as materialized (
    select distinct on (k.kind, v.id) k.kind, v.*, c.*
    from unnest(array_remove(kinds, 'privateTimes')) k (kind)
    cross join lateral jsonb_array_elements(coalesce(nullif(logs -> k.kind, 'null'), '[]')) i (item)
    cross join lateral (select (i.item ->> 'id')::uuid as id, i.item,
      app.moment(i.item, case when k.kind = 'network' then 'from' else 'at' end) as at,
      app.end_of(i.item) as until, coalesce(i.item -> 'image' = 'true', false) as is_image,
      app.short_text(i.item, 'name') as name) v
    left join public.device_assignments w on w.device_id = device.id and w.account_id is null and w.starts_at <= v.at
      and coalesce(w.ends_at > v.at, true)
    left join lateral app.credit(device.id, i.item ->> 'account', v.at) c on v.at <= now() and v.at > now() - interval '10 days'
      and (k.kind = 'clipboard' or w.ownership = 'company') and not app.is_private(device.id, device.entity_id, v.at)
      and coalesce(v.until >= v.at, true)
      and case k.kind
        when 'usb' then app.short_text(i.item, 'device') is not null and i.item ->> 'event' in ('plugged_in', 'removed')
        when 'scans' then app.short_text(i.item, 'scanner') is not null
        when 'clipboard' then v.at >= clipboard_since and (v.is_image or i.item ->> 'text' ~ '\S')
        when 'network' then case i.item ->> 'kind' when 'drop' then v.until is not null
          when 'wifi' then v.name is not null when 'cable' then v.name is not null end
        when 'signIns' then w.device_use <> 'shared'
        else true end
    order by k.kind, v.id, v.until
  ),
  fits as (select s.*, device.entity_id as customer from sent s where s.location_id is not null),
  usb as (
    insert into public.usb_events (entity_id, device_id, sent_id, person_id, location_id, area_id, happened_at, usb_device, is_plugged_in)
      select f.customer, device.id, f.id, f.person_id, f.location_id, f.area_id, f.at, app.short_text(f.item, 'device'),
        f.item ->> 'event' = 'plugged_in'
      from fits f where f.kind = 'usb' on conflict do nothing),
  scans as (
    insert into public.scan_events (entity_id, device_id, sent_id, person_id, location_id, area_id, happened_at, scanner, app_name, file_name)
      select f.customer, device.id, f.id, f.person_id, f.location_id, f.area_id, f.at, app.short_text(f.item, 'scanner'),
        app.short_text(f.item, 'app'), nullif(left(trim(f.item ->> 'file'), 300), '')
      from fits f where f.kind = 'scans' on conflict do nothing),
  copies as (
    insert into public.clipboard_events (entity_id, device_id, sent_id, person_id, location_id, area_id, happened_at, copied_text)
      select f.customer, device.id, f.id, f.person_id, f.location_id, f.area_id, f.at,
        case when not f.is_image then left(f.item ->> 'text', 1000) end
      from fits f where f.kind = 'clipboard' on conflict do nothing),
  connections as (
    insert into public.network_events (entity_id, device_id, sent_id, person_id, location_id, area_id, started_at, kind, name, ended_at)
      select f.customer, device.id, f.id, f.person_id, f.location_id, f.area_id, f.at, f.item ->> 'kind',
        case when f.item ->> 'kind' <> 'drop' then f.name end, case when f.until is not null then greatest(f.at, app.outside_private(device, f.until)) end
      from fits f where f.kind = 'network' on conflict do nothing),
  wrong as (
    insert into public.failed_signins (entity_id, device_id, sent_id, person_id, location_id, area_id, happened_at, account_name)
      select f.customer, device.id, f.id, f.person_id, f.location_id, f.area_id, f.at,
        -- An employee's own device has private accounts too, and they are never named.
        case when device.ownership = 'company' then f.name end
      from fits f where f.kind = 'signIns' on conflict do nothing returning happened_at)
  select (select array_agg(s.id) from sent s where s.location_id is null
      -- One that began too long ago to be new, and whose end has just been saved.
      and not exists (select from public.network_events e where s.kind = 'network' and e.entity_id = device.entity_id
        and e.device_id = device.id and e.sent_id = s.id)),
    (select array_agg(distinct w.happened_at) from wrong w)
    into others, tries;
  foreach at in array coalesce(tries, '{}') loop
    perform app.note_failed_signin(device, at);
  end loop;
  return coalesce(refused, '{}') || coalesce(others, '{}');
end $function$;
revoke all on function app.save_logs(public.devices, jsonb) from public, anon, authenticated, service_role;

create function app.save_minutes(device public.devices, minutes jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  idle_after constant int := (select e.idle_after_minutes from public.entities e where e.id = device.entity_id);
  refused jsonb;
  spans jsonb;
  span record;
begin
  with sent as materialized (
    select m ->> 'at' as said, m ->> 'state' as state, v.*, m -> 'mouse' = 'true' as mouse, c.*,
      c.location_id is not null and coalesce(m ->> 'state' in ('active', 'private', 'locked'), false) as fits
    from jsonb_array_elements(minutes) m
    cross join lateral (select app.moment(m, 'at') as sent_at) t
    cross join lateral (select date_trunc('minute', t.sent_at) as at,
      least(coalesce(app.whole_number(m, 'keys'), 0), 5000) as keys,
      least(coalesce(app.whole_number(m, 'clicks'), 0), 5000) as clicks) v
    left join lateral app.credit(device.id, m ->> 'account', v.at) c on v.at <= now() and v.at > now() - interval '10 days'
  ),
  saved as (
    insert into public.activity_minutes
        (entity_id, device_id, person_id, location_id, area_id, minute_at, state, keys, clicks, mouse_active)
      select device.entity_id, device.id, s.person_id, s.location_id, s.area_id, s.at, s.state,
        case when s.state = 'active' then s.keys else 0 end, case when s.state = 'active' then s.clicks else 0 end,
        s.state = 'active' and coalesce(s.mouse, false)
      from sent s where s.fits
      on conflict do nothing returning person_id, minute_at
  )
  select (select jsonb_agg(s.said) from sent s where not s.fits),
    (select jsonb_agg(g) from (select person_id, min(minute_at) as first_at, max(minute_at) as last_at
      from saved group by person_id) g)
    into refused, spans;

  for span in select * from jsonb_to_recordset(spans) as s (person_id uuid, first_at timestamptz, last_at timestamptz) loop
    perform app.mark_idle(device, span.person_id, span.first_at, span.last_at, idle_after);
    -- The minutes just before and after can have become idle too, and they can belong to another day.
    perform app.note_days(device, span.person_id, span.first_at - idle_after * interval '1 minute',
      least(now(), span.last_at + idle_after * interval '1 minute'));
  end loop;
  return coalesce(refused, '[]');
end $function$;
revoke all on function app.save_minutes(public.devices, jsonb) from public, anon, authenticated, service_role;

create function app.save_notices(device public.devices, notices jsonb)
 RETURNS uuid[]
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  refused uuid[];
begin
  with sent as materialized (
    select (n ->> 'id')::uuid as id, app.whole_number(n, 'version') as version, v.at, a.id as account_id, a.name, c.person_id, c.location_id
    from jsonb_array_elements(notices) n
    -- A notice can't be read in the future.
    cross join lateral (select case when app.moment(n, 'at') > now() then now() else app.moment(n, 'at') end as at) v
    left join public.device_accounts a on a.device_id = device.id and a.fingerprint = n ->> 'account'
    left join lateral app.credit(device.id, a.fingerprint, v.at) c on true
  ),
  saved as (
    insert into public.notice_confirmations (entity_id, device_id, id, person_id, account_id, account_name, notice_version,
        confirmed_at)
      select device.entity_id, device.id, s.id, s.person_id, s.account_id, s.name, s.version, s.at from sent s
      where s.name is not null and s.version is not null and s.location_id is not null
      on conflict do nothing
  )
  select array_agg(s.id) into refused from sent s
    where s.name is null or s.version is null or s.location_id is null;
  return coalesce(refused, '{}');
end $function$;
revoke all on function app.save_notices(public.devices, jsonb) from public, anon, authenticated, service_role;

create function app.save_prints(device public.devices, prints jsonb)
 RETURNS uuid[]
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  refused uuid[];
begin
  -- A copied key can't fill the database. A device keeps them and tries again later.
  if (select count(*) >= 2000 from public.print_jobs j
    where j.entity_id = device.entity_id and j.device_id = device.id and j.created_at > now() - interval '1 hour')
  then
    raise exception 'limit_reached';
  end if;
  with sent as materialized (
    select distinct on (v.id) v.*, c.* from jsonb_array_elements(prints) p
    cross join lateral (select (p ->> 'id')::uuid as id, app.moment(p, 'at') as at,
      nullif(left(trim(p ->> 'document'), 300), '') as document, app.short_text(p, 'printer') as printer, app.short_text(p, 'app') as app_name,
      app.whole_number(p, 'pages') as pages, app.whole_number(p, 'copies') as copies,
      p -> 'colour' = 'true' as is_colour, p -> 'pageImages' = 'true' as has_images) v
    left join lateral app.log_credit(device, p ->> 'account', v.at) c on v.printer is not null and v.pages is not null and v.copies is not null
    order by v.id
  ),
  saved as (
    insert into public.print_jobs (entity_id, device_id, sent_id, person_id, location_id, area_id, printed_at, document, printer, pages,
        copies, is_colour, app_name, has_images)
      select device.entity_id, device.id, s.id, s.person_id, s.location_id, s.area_id, s.at, s.document, s.printer, s.pages, s.copies,
        coalesce(s.is_colour, false), s.app_name, coalesce(s.has_images, false)
      from sent s where s.location_id is not null
      on conflict do nothing)
  select array_agg(s.id) into refused from sent s where s.location_id is null;
  return coalesce(refused, '{}');
end $function$;
revoke all on function app.save_prints(public.devices, jsonb) from public, anon, authenticated, service_role;

create function app.save_said(device public.devices, logs jsonb)
 RETURNS uuid[]
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  disputes constant jsonb := coalesce(nullif(logs -> 'disputes', 'null'), '[]');
  answers constant jsonb := coalesce(nullif(logs -> 'idleAnswers', 'null'), '[]');
  item jsonb;
  person public.users;
  refused uuid[] := '{}';
  others uuid[];
begin
  perform app.check_list(disputes, 50, true);
  perform app.check_list(answers, 100, true);
  for item in select d.value from jsonb_array_elements(disputes) d loop
    select u.* into person from public.users u where u.id = app.shown_to(device, item ->> 'account', now());
    -- The same one again was saved already.
    if exists (select from public.alert_disputes d where d.entity_id = device.entity_id and d.alert_id::text = item ->> 'alert'
        and d.comment = trim(item ->> 'comment')) then
      continue;
    end if;
    begin
      if person.id is null or not pg_input_is_valid(item ->> 'alert', 'uuid') then
        raise exception 'not_found';
      end if;
      perform app.open_dispute(person, (item ->> 'alert')::uuid, item ->> 'comment');
    exception when raise_exception then
      refused := refused || (item ->> 'id')::uuid;
    end;
  end loop;

  if jsonb_array_length(answers) = 0 then
    return refused;
  end if;
  -- A copied key can't fill the database.
  if (select count(*) >= 500 from public.idle_answers i where i.entity_id = device.entity_id and i.device_id = device.id
      and i.started_at > now() - interval '11 days' and i.created_at > now() - interval '1 hour') then
    raise exception 'limit_reached';
  end if;
  with sent as (
    select distinct on (v.id) v.*, c.* from jsonb_array_elements(answers) i (item)
      cross join lateral (select (i.item ->> 'id')::uuid as id, app.moment(i.item, 'from') as since, app.end_of(i.item) as until,
        app.moment(i.item, 'to') as said_until, i.item ->> 'answer' as answer, nullif(left(trim(i.item ->> 'note'), 200), '') as note) v
      left join lateral (select c.* from app.credit(device.id, i.item ->> 'account', v.since) c
        where c.person_id = app.shown_to(device, i.item ->> 'account', v.since)) c
        on v.since > now() - interval '10 days' and v.until > v.since and v.said_until < now() + interval '10 minutes'
          and v.until - v.since <= interval '1 day' and v.answer in ('meeting', 'phone_call', 'break', 'away')
          and not app.is_private(device.id, device.entity_id, v.since)
      order by v.id),
  saved as (
    insert into public.idle_answers (entity_id, device_id, sent_id, person_id, location_id, area_id, started_at, ended_at, answer, note)
      select device.entity_id, device.id, s.id, s.person_id, s.location_id, s.area_id, s.since, s.until, s.answer, s.note
      from sent s where s.person_id is not null and s.location_id is not null on conflict do nothing)
  select array_agg(s.id) into others from sent s where s.person_id is null or s.location_id is null;
  return refused || coalesce(others, '{}');
end $function$;
revoke all on function app.save_said(public.devices, jsonb) from public, anon, authenticated, service_role;

create function app.save_steady(device public.devices, logs jsonb)
 RETURNS uuid[]
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  list constant jsonb := coalesce(nullif(logs -> 'steadyInput', 'null'), '[]');
  refused uuid[] := '{}';
  item jsonb;
  since timestamptz;
  until timestamptz;
  gap numeric;
  what text;
  whose uuid;
begin
  perform app.check_list(list, 50, true);
  for item in select e from jsonb_array_elements(list) e loop
    since := app.moment(item, 'from');
    until := app.end_of(item);
    gap := case when jsonb_typeof(item -> 'gap') = 'number' then (item ->> 'gap')::numeric end;
    what := coalesce(app.short_text(item, 'tool'), app.short_text(item, 'app'));
    whose := null;
    if until - since between interval '30 minutes' and interval '1 day' and since > now() - interval '10 days'
      -- Moves less than a second apart are one move, as a hand makes them.
      and gap <= 600 and gap >= (case item ->> 'input' when 'moves' then 1 when 'clicks' then 0.1 end)
    then
      select c.person_id into whose from app.credit(device.id, item ->> 'account', since) c
        where c.person_id is not null and c.location_id is not null
          and not app.is_private(device.id, device.entity_id, since)
          and not exists (select from public.private_time t where t.entity_id = device.entity_id and t.device_id = device.id
            and t.started_at < until and coalesce(t.ended_at > since, true))
          and not exists (select from public.activity_minutes m where m.entity_id = device.entity_id and m.device_id = device.id
            and m.minute_at >= since and m.minute_at < until and (m.keys > 0 or m.state = 'private') and m.minute_at + interval '1 minute' <= until)
          -- A device has one mouse.
          and not exists (select from public.anomaly_flags f where f.entity_id = device.entity_id and f.device_id = device.id and f.kind = 'steady_input'
            and f.mark <> ((item ->> 'id')::uuid)::text and f.started_at < until and f.ended_at > since);
    end if;
    if whose is null then
      refused := refused || (item ->> 'id')::uuid;
      continue;
    end if;
    insert into public.anomaly_flags as f (entity_id, person_id, device_id, kind, day, mark, started_at, ended_at, app, detail)
      values (device.entity_id, whose, device.id, 'steady_input',
        (since at time zone coalesce(app.zone_of(whose, device.id), 'Asia/Kolkata'))::date, (item ->> 'id')::uuid::text, since, until, what,
        jsonb_strip_nulls(jsonb_build_object('gap', round(gap, 1), 'minutes', floor(extract(epoch from until - since) / 60),
          'input', item ->> 'input', 'app', app.short_text(item, 'app'), 'tool', app.short_text(item, 'tool'))))
      on conflict (entity_id, person_id, day, kind, mark) do update set ended_at = excluded.ended_at, app = excluded.app, detail = excluded.detail
        where excluded.ended_at > f.ended_at;
    -- What a program does says nothing about who works there, so the day is looked at once more.
    perform app.note_days(device, whose, since, until);
  end loop;
  return refused;
end $function$;
revoke all on function app.save_steady(public.devices, jsonb) from public, anon, authenticated, service_role;

create or replace function app.scope_devices(customer uuid, picked public.scope_items[], people uuid[])
 RETURNS SETOF public.devices
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select p.* from public.devices p
  where p.entity_id = customer and p.seat_state = 'ok' and p.removed_at is null and (p.person_id = any (people)
    or (p.device_use = 'shared' and p.area_id in (
      select app.items_areas(array(select i from unnest(picked) i where i.side = 'include'))
      except select app.items_areas(array(select i from unnest(picked) i where i.side = 'exclude'))))
    or exists (select from public.device_accounts a where a.device_id = p.id and a.person_id = any (people)));
$function$;

create function app.screens_of(device public.devices)
 RETURNS integer
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select greatest(1, least(16, coalesce((select jsonb_array_length(h.displays) from public.device_hardware h
    where h.entity_id = device.entity_id and h.device_id = device.id and jsonb_typeof(h.displays) = 'array'
    order by h.seen_from desc limit 1), 1)));
$function$;
revoke all on function app.screens_of(public.devices) from public, anon, authenticated, service_role;

create function app.seat_for(device public.devices)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if device.seat_state = 'ok' then
    return 'ok';
  end if;
  perform app.hold_seats(device.entity_id);
  return case when
    (select count(*) from public.devices p where p.entity_id = device.entity_id and p.seat_state = 'ok')
      < coalesce((app.current_term(device.entity_id)).device_seats, 0)
    then 'ok' else 'waiting' end;
end $function$;
revoke all on function app.seat_for(public.devices) from public, anon, authenticated, service_role;

create or replace function app.seat_waits()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not app.has_bought(new.entity_id, 'monitoring') then
    return null;
  end if;
  if not exists (select from public.alerts a
    where a.entity_id = new.entity_id and a.type = 'seat_waiting' and a.fired_at > now() - interval '1 day')
  then
    perform app.email_super_admins(new.entity_id, 'seat_waiting', jsonb_build_object('device', new.number));
  end if;
  perform app.raise_alert(new, 'seat_waiting', now());
  return null;
end $function$;

create or replace function app.settle_seats(customer uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  perform app.hold_seats(customer);
  perform set_config('app.settling_seats', 'on', true);
  update public.devices p set seat_state = ranked.seat
  from (
    select q.id, case when row_number() over (order by q.seat_state = 'ok' desc, q.sequence)
      <= coalesce((app.current_term(customer)).device_seats, 0) then 'ok' else 'waiting' end as seat
    from public.devices q where q.entity_id = customer and q.seat_state <> 'unassigned'
  ) ranked
  where p.id = ranked.id and p.seat_state <> ranked.seat;
  perform set_config('app.settling_seats', '', true);
end $function$;

create or replace function app.settle_timer(entry public.timer_entries, at timestamp with time zone)
 RETURNS public.timer_entries
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  person constant public.users := (select u from public.users u where u.id = entry.person_id);
  company constant public.entities := (select c from public.entities c where c.id = entry.entity_id);
  allowed constant interval := company.timer_safety_hours * interval '1 hour';
  watched boolean;
  begins timestamptz;
  on_times tstzmultirange;
  idle_was tstzmultirange;
  idle_now tstzmultirange;
  private_was tstzmultirange;
  private_now tstzmultirange;
  worked interval := '0';
  piece record;
begin
  if entry.state <> 'stopped' then
    watched := app.idle_is_known(person.id)
      and (select app.pauses_when_idle(t) from public.tasks t where t.id = entry.task_id);
    if watched and entry.idle_from is null then
      -- What came before was meant to go on without the device.
      entry.idle_from := at;
    elsif not watched and entry.idle_from is not null then
      entry.idle_from := null;
      if app.open_kind(entry) = 'idle' then
        perform app.switch_timer(entry, 'work', at);
        entry.state := 'running';
      end if;
    end if;
  end if;

  select coalesce(range_agg(tstzrange(s.from_at, coalesce(s.to_at, 'infinity'))), '{}'),
      coalesce(range_agg(tstzrange(s.from_at, coalesce(s.to_at, 'infinity'))) filter (where s.kind = 'idle'), '{}'),
      coalesce(range_agg(tstzrange(s.from_at, coalesce(s.to_at, 'infinity'))) filter (where s.kind = 'private'), '{}')
    into on_times, idle_was, private_was from public.timer_segments s
    where s.entity_id = entry.entity_id and s.timer_entry_id = entry.id and s.kind <> 'paused';
  private_now := on_times * app.private_in(entry, on_times, private_was, at);
  idle_now := idle_was;
  if entry.idle_from is not null then
    -- The newest minutes are looked at each time, and older ones when they arrive late. Those just before a late one can turn
    -- out to be idle with it.
    begins := greatest(entry.idle_from, least(
      coalesce(entry.checked_at, entry.idle_from) - (company.idle_after_minutes + 20) * interval '1 minute', (
      select min(m.minute_at) - company.idle_after_minutes * interval '1 minute' from public.activity_minutes m
      where m.entity_id = entry.entity_id and m.person_id = entry.person_id and m.minute_at <= at
        and m.minute_at > entry.idle_from - interval '1 minute' and m.created_at > entry.checked_at - interval '2 minutes')));
    idle_now := idle_was - tstzmultirange(tstzrange(begins, 'infinity')) + (on_times * tstzmultirange(tstzrange(begins, 'infinity'))
      * app.idle_times(person, begins, least(at, entry.ended_at), least(at, entry.ended_at),
        greatest(entry.idle_from, entry.resumed_at, (select max(lower(r.part)) from unnest(on_times) r (part))), company.idle_after_minutes));
  end if;
  -- Of a time that is both, Private time says more.
  idle_now := idle_now - private_now;
  if idle_now <> idle_was or private_now <> private_was then
    delete from public.timer_segments s
      where s.entity_id = entry.entity_id and s.timer_entry_id = entry.id and s.kind <> 'paused';
    insert into public.timer_segments (entity_id, timer_entry_id, from_at, to_at, kind)
      select entry.entity_id, entry.id, lower(r.part), nullif(upper(r.part), 'infinity'), r.kind
      from (select unnest(on_times - idle_now - private_now) as part, 'work' as kind union all select unnest(idle_now), 'idle'
        union all select unnest(private_now), 'private') r;
    if entry.state <> 'stopped' then
      entry.state := case app.open_kind(entry) when 'work' then 'running' else 'paused' end;
    end if;
  end if;
  update public.timer_entries e set state = entry.state, idle_from = entry.idle_from, checked_at = at
    where e.id = entry.id returning * into entry;

  if entry.state <> 'stopped' then
    for piece in select s.kind, s.from_at, coalesce(s.to_at, at) - s.from_at as lasted from public.timer_segments s
      where s.entity_id = entry.entity_id and s.timer_entry_id = entry.id and s.kind <> 'paused' order by s.from_at loop
      if piece.kind = 'work' then
        worked := worked + piece.lasted;
        if worked >= allowed then
          return app.end_timer(entry, piece.from_at + piece.lasted - (worked - allowed), 'safety');
        end if;
      elsif piece.lasted >= allowed then
        return app.end_timer(entry, piece.from_at + allowed, 'safety');
      end if;
    end loop;
  end if;
  return entry;
end $function$;

create function app.shown_to(device public.devices, account text, at timestamp with time zone)
 RETURNS uuid
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select c.person_id from app.credit(device.id, account, at) c where account is not null and c.location_id is not null
    and app.has_my_day(c.person_id) and not (device.device_use = 'personal' and device.ownership = 'company' and exists (
      select from public.device_accounts o where o.device_id = device.id and o.fingerprint <> account and o.last_used_at > at - interval '7 days'));
$function$;
revoke all on function app.shown_to(public.devices, text, timestamp with time zone) from public, anon, authenticated, service_role;

create or replace function app.silent_devices(at timestamp with time zone)
 RETURNS TABLE(id uuid, entity_id uuid, person_id uuid, last_seen_at timestamp with time zone, minutes integer, rule_id uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with rules as materialized (
    select e.id as customer, r.limit_value * interval '1 minute' as most, r.limit_value as minutes, null::public.rules as rule, null::uuid as rule_id
    from public.entities e cross join lateral app.alert_rule(e.id, 'device_silent') r where e.status = 'active' and r.is_on
    union all
    select r.entity_id, (r.trigger ->> 'minutes')::int * interval '1 minute', (r.trigger ->> 'minutes')::int, r, r.id
    from public.rules r join public.entities e on e.id = r.entity_id and e.status = 'active'
    where r.type = 'offline' and r.deleted_at is null and app.rule_state(r) = 'active'
  ),
  silent as materialized (
    select p.id, p.entity_id, p.last_seen_at, p.location_id, r.most, r.minutes, r.rule, r.rule_id, p as device
    from rules r join public.devices p on p.entity_id = r.customer join public.locations l on l.id = p.location_id
    where p.seat_state = 'ok' and p.removed_at is null and p.last_seen_at <= at - r.most
      and not exists (select from public.alert_silences s where s.entity_id = p.entity_id and s.location_id = p.location_id
        and s.undone_at is null and s.day = (at at time zone l.time_zone)::date)
      and not exists (select from public.lunch_windows w cross join lateral (select (at at time zone l.time_zone)::date as day) o
        where w.entity_id = p.entity_id and w.location_id = p.location_id
          and (o.day + w.from_minute * interval '1 minute') at time zone l.time_zone < at
          and (o.day + w.to_minute * interval '1 minute') at time zone l.time_zone > at - r.most)
  ),
  people as (
    select s.*, u.id as person_id, l.time_zone
    from silent s join public.device_assignments a on a.entity_id = s.entity_id and a.device_id = s.id and a.ends_at is null
    join public.users u on u.id = a.person_id and u.status = 'active' and u.is_monitored
    join public.locations l on l.id = u.home_location_id
    where not exists (select from public.device_assignments o join public.devices p on p.id = o.device_id
      where o.entity_id = a.entity_id and o.person_id = a.person_id and o.ends_at is null and p.last_seen_at > at - s.most)
      and (s.rule_id is null or ((s.rule).active_since <= at and app.covers(s.rule, s.device, u.id) and app.rule_holds(s.rule, s.id, u.id, at)))
  ),
  -- The device that each of them used last, whether it was reported or not.
  due as (
    select distinct on (w.rule_id, w.person_id) w.*
    from people w
    left join lateral (select d.first_at, d.shift_from, d.shift_to from public.daily_summaries d where d.entity_id = w.entity_id
      and d.person_id = w.person_id and d.day between at::date - 2 and at::date + 1 and d.day_from <= at and d.day_to > at limit 1) today on true
    left join lateral (
      select max(t.from_at) as from_at from (
        select (o.day + s.starts) at time zone w.time_zone as from_at, (o.day + s.starts + case when s.ends > s.starts then s.ends - s.starts
          else s.ends - s.starts + interval '1 day' end) at time zone w.time_zone as to_at
        from public.team_members m join public.shifts s on s.entity_id = m.entity_id and s.team_id = m.team_id
        cross join generate_series((at at time zone w.time_zone)::date - 1, (at at time zone w.time_zone)::date + 1, interval '1 day') g
        cross join lateral (select g::date as day) o
        where m.entity_id = w.entity_id and m.user_id = w.person_id) t
      where t.from_at < at + interval '12 hours'
      having bool_or(t.from_at <= at and t.to_at > at) and max(t.from_at) <= at) theirs on true
    where case
      when today.first_at is not null then today.shift_from <= at - w.most and today.shift_to > at
      else theirs.from_at <= at - w.most and exists (select from public.devices p where p.entity_id = w.entity_id
        and p.location_id = w.location_id and p.id <> w.id and p.last_seen_at >= theirs.from_at) end
    order by w.rule_id, w.person_id, w.last_seen_at desc, w.id
  ),
  -- Whether that place is up: another device there has been on for as long as this one is silent, so nobody is still starting again.
  unreported as (
    select d.*, exists (select from public.devices p where p.entity_id = d.entity_id and p.location_id = d.location_id and p.id <> d.id
      and p.last_seen_at > at - interval '5 minutes' and exists (select from public.activity_minutes m where m.entity_id = p.entity_id
        and m.device_id = p.id and m.minute_at > at - d.most - interval '5 minutes' and m.minute_at <= at - d.most)) as place_is_up
    from due d where not exists (select from public.alerts a where a.entity_id = d.entity_id and a.device_id = d.id
      and a.type = case when d.rule_id is null then 'device_silent' else 'rule' end and a.rule_id is not distinct from d.rule_id
      and a.fired_at > d.last_seen_at)
  ),
  spoken as (
    select u.*, row_number() over (partition by u.rule_id, u.location_id, u.place_is_up order by u.last_seen_at, u.id) as place
    from unreported u where u.place_is_up or not exists (select from public.alerts a join public.devices p on p.id = a.device_id
      where a.entity_id = u.entity_id and a.type = case when u.rule_id is null then 'device_silent' else 'rule' end
        and a.rule_id is not distinct from u.rule_id and a.fired_at > u.last_seen_at and p.location_id = u.location_id)
  )
  select distinct s.id, s.entity_id, p.person_id, s.last_seen_at, s.minutes, s.rule_id from spoken s join public.devices p on p.id = s.id
    where s.place_is_up or s.place = 1 order by s.last_seen_at limit 200;
$function$;

create or replace function app.states_of(customer uuid, people uuid[])
 RETURNS TABLE(person_id uuid, state text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with used as materialized (
    select a.person_id as id, count(distinct p.id) as devices,
      count(distinct p.id) filter (where p.last_seen_at > now() - interval '2 minutes') as online,
      count(distinct p.id) filter (where p.last_seen_at > now() - interval '2 minutes'
        and (p.ownership = 'company' or p.signed_in_account_id is not null)) as in_account
    from public.device_assignments a join public.devices p on p.id = a.device_id
    where a.entity_id = customer and a.person_id = any (people) and a.ends_at is null group by a.person_id
  ),
  latest as materialized (
    select l.person_id as id, min(array_position(array['private', 'active', 'idle', 'locked'], l.state)) as place from (
      select distinct on (m.person_id, m.device_id) m.person_id, m.state from public.activity_minutes m
      where m.entity_id = customer and m.person_id = any (people)
        and m.minute_at >= now() - interval '15 minutes' and m.minute_at <= now()
      order by m.person_id, m.device_id, m.minute_at desc) l
    group by l.person_id
  )
  select e.id, case
    when u.id is null then 'no_device'
    when u.online = 0 then 'offline'
    when u.in_account = 0 then 'not_in_account'
    when l.place = 1 then 'private'
    when l.place = 2 then 'working'
    when l.place is not null then 'idle'
    when exists (select from public.activity_minutes m where m.entity_id = customer and m.person_id = e.id
      and m.minute_at >= lower(app.hours_of(e.id, null, app.day_of(e.id, null, now()))) and m.minute_at <= now())
      then 'offline'
    else 'not_started' end
  from unnest(people) e (id) left join used u on u.id = e.id left join latest l on l.id = e.id;
$function$;

create or replace function app.stop_asking(clip_id uuid, asker uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
      -- The device never heard of it, so there is nothing to save.
      state = case when others is null and r.told_at is null then 'failed' else r.state end
    where r.id = clip.id;
  perform app.write_audit(clip.entity_id, asker, 'Recording', 'recording', clip.id, null, null,
    format('Stopped recording %s (%s)', (select p.number from public.devices p where p.id = clip.device_id), clip.number));
end $function$;

create function app.sum_day(customer uuid, person uuid, device uuid, day date)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  frame constant record := app.frame_of(customer, person, device, day);
  hours constant tstzrange := frame.hours;
  teams constant uuid[] := frame.teams;
  zone constant text := frame.zone;
  -- A day that is over keeps the shifts that it had.
  was constant public.daily_summaries := app.day_over(customer, person, device, day);
  shifts constant jsonb := case when was.id is null then app.permitted_shifts(customer, teams) else was.shifts end;
  breaks_allowed constant public.break_policies := app.break_rule(customer, hours);
  day_state text := case when now() < upper(hours) then 'partial' else 'complete' end;
  rule record;
  s record;
  used record;
  split record;
  shift record;
  rests record;
begin
  select * into rule from app.time_rule(customer, hours);
  select count(*) as minutes,
    min(m.minute_at) filter (where m.state = 'active') as first_at,
    max(m.minute_at) filter (where m.state = 'active') + interval '1 minute' as last_at,
    count(*) filter (where m.state = 'active') as worked,
    count(*) filter (where m.state = 'idle') as idle,
    count(*) filter (where m.state = 'private') as private,
    coalesce(sum(m.keys), 0) as keys,
    coalesce(sum(m.keys) filter (where m.keys >= 10), 0) as typing_keys,
    count(*) filter (where m.keys >= 10) as typing,
    coalesce(sum(m.clicks), 0) as clicks,
    count(*) filter (where m.mouse_active) as mouse,
    range_agg(tstzrange(m.minute_at, m.minute_at + interval '1 minute')) filter (where m.state = 'active') as at_work,
    range_agg(tstzrange(m.minute_at, m.minute_at + interval '1 minute')) filter (where m.state = 'private') as private_time,
    (array_agg(m.area_id order by m.minute_at desc))[1] as area_id
  into s from app.minutes_of(customer, person, device, hours) m;
  -- The day is over by the clock but goes on for this person, who works at night. The job that closes days came too early,
  -- so it is closed 2 hours after it ends.
  if day_state = 'partial' and now() > (day + 1)::timestamp at time zone zone and not exists (
      select from app.days_to_sum w where w.entity_id = customer and w.day = sum_day.day and w.due_at > now()
        and w.person_id is not distinct from person and w.device_id is not distinct from device)
  then
    insert into app.days_to_sum (entity_id, person_id, device_id, day, due_at)
      values (customer, person, device, day, upper(hours) + interval '2 hours');
  end if;

  if s.minutes = 0 then
    -- Not zero: nobody knows. A device that was in contact after the day had simply nothing to tell.
    if day_state = 'partial' or not exists (
        select from public.device_assignments a join public.devices p on p.id = a.device_id
        where a.entity_id = customer and a.starts_at < upper(hours) and coalesce(a.ends_at > lower(hours), true)
          and case when person is not null then a.person_id = person else a.device_id = device end)
      or exists (
        select from public.device_assignments a join public.devices p on p.id = a.device_id
        where a.entity_id = customer and a.starts_at < upper(hours) and coalesce(a.ends_at > lower(hours), true)
          and case when person is not null then a.person_id = person else a.device_id = device end
          and p.last_seen_at >= upper(hours))
    then
      delete from public.daily_summaries d where d.entity_id = customer and d.day = sum_day.day
        and d.person_id is not distinct from person and d.device_id is not distinct from device;
      delete from public.alerts a where a.entity_id = customer and a.person_id = person and a.day = sum_day.day and a.type = 'over_break';
      return;
    end if;
    day_state := 'no_data';
  end if;

  with front as (
    select distinct on (t.minute_at) t.kind, t.name from (
      select a.minute_at, a.kind, lower(a.name) as same, min(a.name) as name, sum(a.seconds) as seconds
      from app.apps_of(customer, person, device, hours) a group by a.minute_at, a.kind, lower(a.name)) t
    order by t.minute_at, t.seconds desc, t.same
  ),
  minutes as (select f.kind, min(f.name) as name, count(*)::int as minutes from front f group by f.kind, lower(f.name))
  select coalesce(array_agg(m.kind order by m.kind, m.name), '{}') as kinds, coalesce(array_agg(m.name order by m.kind, m.name), '{}') as names,
      coalesce(array_agg(m.minutes order by m.kind, m.name), '{}') as minutes
    into used from minutes m;
  perform app.note_names(customer, used.kinds, used.names, true);
  with mine as (
    select a.id, u.minutes from unnest(used.kinds, used.names, used.minutes) u (kind, name, minutes)
    join app.apps_seen a on a.entity_id = customer and a.kind = u.kind and lower(a.name) = lower(u.name)
  )
  select coalesce(array_agg(m.id order by m.id), '{}') as apps, coalesce(array_agg(m.minutes order by m.id), '{}') as minutes,
      coalesce(sum(m.minutes) filter (where j.verdict = 'productive'), 0) as productive,
      coalesce(sum(m.minutes) filter (where j.verdict = 'unproductive'), 0) as unproductive
    into split from mine m
    join app.judge_ids(customer, teams, (select array_agg(n.id) from mine n)) j on j.id = m.id;

  select * into shift from app.nearest_shift(shifts, zone, hours, day, s.first_at);
  select * into rests from app.breaks_of(customer, person, device, zone, day, breaks_allowed,
    tstzmultirange(tstzrange(s.first_at, s.last_at)) - coalesce(s.at_work, '{}') - coalesce(s.private_time, '{}'));

  delete from public.daily_summaries d where d.entity_id = customer and d.day = sum_day.day
    and d.person_id is not distinct from person and d.device_id is not distinct from device;
  insert into public.daily_summaries (entity_id, day, person_id, device_id, area_id, state, first_at, last_at, worked_min, idle_min,
      private_min, productive_min, neutral_min, unproductive_min, keys, typing_keys, typing_min, clicks, mouse_min, idle_discarded,
      time_zone, day_from, day_to, team_ids, apps, app_min, shifts, shift_from, shift_to, late_after, is_late, extra_min,
      away, breaks, break_min)
    values (customer, sum_day.day, person, device,
      case when device is not null then coalesce(s.area_id, (select p.area_id from public.devices p where p.id = device)) end, day_state,
      app.rounded(s.first_at, rule.rounding_minutes, zone), app.rounded(s.last_at, rule.rounding_minutes, zone), s.worked, s.idle, s.private,
      split.productive, s.worked - split.productive - split.unproductive, split.unproductive, s.keys, s.typing_keys, s.typing, s.clicks,
      s.mouse, rule.discard_idle, zone, lower(hours), upper(hours), teams, split.apps, split.minutes,
      shifts, shift.from_at, shift.to_at, shift.late_after,
      -- Late by the real time and by the rounded one, so rounding never makes someone late.
      least(s.first_at, app.rounded(s.first_at, rule.rounding_minutes, zone)) > shift.late_after,
      case when shift.from_at is null then 0
        else app.minutes_in(s.at_work - tstzmultirange(tstzrange(shift.from_at, shift.to_at))) end,
      rests.away, rests.breaks, app.minutes_in(rests.breaks));
  perform app.note_over_break(customer, person, day, breaks_allowed, rests.lunch, rests.breaks);
end $function$;
revoke all on function app.sum_day(uuid, uuid, uuid, date) from public, anon, authenticated, service_role;

create or replace function app.target_for_device(target text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select case when target like 'Category: %' then jsonb_build_object('sites', (select c.sites from app.site_categories c where c.name = substr(target, 11)))
    when target ~ '^([a-z0-9-]+\.)+[a-z][a-z0-9-]+$' then jsonb_build_object('sites', jsonb_build_array(target))
    else jsonb_build_object('app', target) end;
$function$;

create or replace function app.tell_alert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  own_event constant boolean := (select t.message <> 'alert.raised' from app.alert_types t where t.type = new.type);
  facts constant jsonb := app.alert_facts(new);
  one record;
begin
  if new.type = 'rule' then
    perform app.tell_rule(new);
    return null;
  end if;
  -- A budget has its own readers.
  if new.type <> 'over_budget' then
    for one in select * from app.alert_people(new.entity_id, new.type, new.person_id) loop
      if new.delivery = 'digest' and not one.in_app_only then
        insert into app.digest_lines (user_id, alert_id) values (one.reader, new.id);
      end if;
      if not own_event then
        perform app.notify(one.reader, 'alert_raised', facts, app.alert_link(new, one.reader),
          one.in_app_only or new.delivery = 'digest');
      end if;
    end loop;
  end if;
  -- In Interactive mode people see their own alerts, and can say that one is wrong.
  if new.person_id is not null and app.is_told(new.type) and app.has_my_day(new.person_id) then
    perform app.notify(new.person_id, 'my_alert', facts, '/me-alerts', true);
  end if;
  return null;
exception when others then
  -- The alert and what a device sent with it stay. The database's log says what went wrong.
  raise warning 'Telling about alert % failed: % %', new.id, sqlstate, sqlerrm;
  return null;
end $function$;

create function app.tell_uninstall(device public.devices, asked public.uninstall_requests)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  facts constant jsonb := jsonb_build_object('device', device.number, 'approver', asked.typed_number,
    'sent_to', case when asked.state = 'waiting' then
      (select trim(u.first_name || ' ' || coalesce(u.last_name, '')) from public.users u where u.id = asked.approver_id) end,
    'offline', case when asked.reason = 'offline' then 'yes' end);
begin
  perform app.write_audit(device.entity_id, null, 'Uninstall', 'device', device.id, null, null,
    format('Uninstall attempt on %s · approver User ID %s · %s', device.number, coalesce(nullif(asked.typed_number, ''), 'left empty'),
      case when asked.state = 'waiting' then 'code sent' when asked.reason = 'offline' then 'refused, because the device was offline'
        else 'not approved' end), 'system');
  perform app.raise_alert(device, 'uninstall', asked.asked_at);
  perform app.fire_rules(device, 'tamper', asked.asked_at, '{}', 'removal');
  if not (app.alert_rule(device.entity_id, 'uninstall')).is_on then
    return;
  end if;
  if asked.reason = 'offline' then
    if (app.hit('uninstall offline told ' || device.id, 1, '1 hour', '1 hour')).wait_seconds > 0 then
      return;
    end if;
  end if;
  perform app.notify(p.reader, 'uninstall_tried', facts, '/mon-uninstall', p.in_app_only)
    from app.alert_people(device.entity_id, 'uninstall', null) p;
end $function$;
revoke all on function app.tell_uninstall(public.devices, public.uninstall_requests) from public, anon, authenticated, service_role;

create or replace function app.term_details(term public.subscriptions)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object('plan', term.plan, 'device_seats', term.device_seats, 'work_seats', term.work_seats,
    'price', term.price, 'device_price', term.device_price, 'work_price', term.work_price,
    'discount_percent', term.discount_percent, 'term_start', term.term_start, 'term_end', term.term_end);
$function$;

create function app.timed_minutes(customer uuid, person uuid, day date, hours tstzrange, zone text, teams uuid[])
 RETURNS TABLE(minute_at timestamp with time zone, keys integer, clicks integer, device_id uuid, hour integer, slot integer, kind text)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
begin
  return query with pieces as materialized (select * from app.apps_of(customer, person, null, hours)),
    names as (select distinct p.kind, p.name from pieces p),
    verdicts as materialized (
      select j.* from app.judge_names(customer, teams, (select array_agg(n.kind order by n.kind, n.name) from names n),
        (select array_agg(n.name order by n.kind, n.name) from names n)) j
    ),
    -- As in app.sum_day.
    front as (
      select distinct on (t.minute_at) t.minute_at, t.kind, t.name from (
        select p.minute_at, p.kind, lower(p.name) as same, min(p.name) as name, sum(p.seconds) as seconds
        from pieces p group by p.minute_at, p.kind, lower(p.name)) t
      order by t.minute_at, t.seconds desc, t.same
    ),
    judged as (select f.minute_at, v.verdict from front f join verdicts v on v.kind = f.kind and v.name = f.name),
    recorded as materialized (select m.* from app.minutes_of(customer, person, null, hours) m),
    rests as (select d.breaks from public.daily_summaries d
      where d.entity_id = customer and d.person_id = person and d.day = timed_minutes.day),
    minutes as (
      select m.minute_at, case when m.minute_at <@ (select r.breaks from rests r) then 'break' else m.state end as state,
        m.keys, m.clicks, m.device_id
      from recorded m
      union all
      select g.at, 'break', 0, 0, null from rests r cross join unnest(r.breaks) b
        cross join generate_series(lower(b), upper(b) - interval '1 minute', interval '1 minute') g (at)
        where not exists (select from recorded m where m.minute_at = g.at)
    )
    select m.minute_at, m.keys, m.clicks, m.device_id, extract(hour from m.minute_at at time zone zone)::int,
      extract(hour from m.minute_at at time zone zone)::int * 60
        + extract(minute from m.minute_at at time zone zone)::int / 10 * 10,
      case when m.state = 'active' then coalesce(j.verdict, 'neutral') else m.state end
    from minutes m left join judged j on j.minute_at = m.minute_at;
end $function$;
revoke all on function app.timed_minutes(uuid, uuid, date, tstzrange, text, uuid[]) from public, anon, authenticated, service_role;

create or replace function app.typed_conditions(typed jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
  answer jsonb := '{}';
  box text;
begin
  foreach box in array '{shift,off_shift,no_timer}'::text[] loop
    if typed -> box = 'true' then
      answer := answer || jsonb_build_object(box, true);
    end if;
  end loop;
  -- Nothing can happen in both.
  perform app.need(not answer ?& '{shift,off_shift}', 'valid');
  foreach box in array '{days,device_use,ownership}'::text[] loop
    if coalesce(typed -> box, 'null') <> 'null' then
      perform app.need(jsonb_typeof(typed -> box) = 'array' and jsonb_array_length(typed -> box) > 0
        and not exists (select from jsonb_array_elements_text(typed -> box) v where v <> all (case box
          when 'days' then '{1,2,3,4,5,6,7}' when 'device_use' then '{personal,multi_user,shared}' else '{company,employee}' end::text[])), 'valid');
      answer := answer || jsonb_build_object(box, (select jsonb_agg(distinct v.value) from jsonb_array_elements(typed -> box) v));
    end if;
  end loop;
  if coalesce(typed -> 'app', 'null') <> 'null' then
    perform app.need(trim(typed ->> 'app') <> '' and char_length(trim(typed ->> 'app')) <= 120, 'valid');
    answer := answer || jsonb_build_object('app', trim(typed ->> 'app'));
  end if;
  perform app.need(answer <> '{}', 'valid');
  return answer;
end $function$;

create function app.uninstall_command(device public.devices)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('name', 'uninstall', 'id', r.id)), '[]')
  from public.uninstall_requests r where r.entity_id = device.entity_id and r.device_id = device.id and r.state = 'approved';
$function$;
revoke all on function app.uninstall_command(public.devices) from public, anon, authenticated, service_role;

create function app.update_command(device public.devices)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  rollout constant public.program_rollouts := app.this_rollout();
begin
  if rollout.id is null then
    return '[]';
  end if;
  if device.program_version = rollout.version then
    update app.rollout_devices set arrived_at = clock_timestamp()
      where rollout_id = rollout.id and device_id = device.id and given_at is not null and arrived_at is null;
    return '[]';
  end if;
  if rollout.state <> 'running'
    or not coalesce(app.version_parts(device.program_version) < app.version_parts(rollout.version), false)
    or (rollout.share < 100
      and not exists (select from app.rollout_devices c where c.rollout_id = rollout.id and c.device_id = device.id))
  then
    return '[]';
  end if;
  insert into app.rollout_devices as c (rollout_id, device_id, given_at) values (rollout.id, device.id, clock_timestamp())
    on conflict (rollout_id, device_id) do update set given_at = excluded.given_at where c.given_at is null;
  return (select jsonb_build_array(jsonb_build_object('name', 'update', 'version', v.version, 'sha256', v.file_hash))
    from public.program_versions v where v.version = rollout.version);
end $function$;
revoke all on function app.update_command(public.devices) from public, anon, authenticated, service_role;

create function app.wake_channel(device uuid)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  insert into app.wake_channels (device_id) values (device) on conflict do nothing;
  return (select w.name from app.wake_channels w where w.device_id = device);
end $function$;
revoke all on function app.wake_channel(uuid) from public, anon, authenticated, service_role;

create function app.would_have_fired(customer uuid, people uuid[], devices uuid[], type text, trigger jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
#variable_conflict use_variable
declare
  zone constant text := (select e.time_zone from public.entities e where e.id = customer);
  day constant date := (now() at time zone zone)::date - 1;
  since constant timestamptz := day::timestamp at time zone zone;
  until constant timestamptz := (day + 1)::timestamp at time zone zone;
  minutes constant int := (trigger ->> 'minutes')::int;
begin
  case type
    when 'web' then
      return (with pieces as (
          select a.device_id, a.started_at, a.ended_at, a.started_at > max(a.ended_at) over (partition by a.device_id order by a.started_at, a.id
            rows between unbounded preceding and 1 preceding) + interval '30 seconds' as begins
          from public.app_usage a where a.entity_id = customer and a.device_id = any (devices) and a.started_at >= since and a.started_at < until
            and app.is_target(trigger ->> 'what', a.app_name, a.site_host)),
        runs as (select p.*, count(*) filter (where p.begins) over (partition by p.device_id order by p.started_at, p.ended_at) as run from pieces p)
        select count(*) from (select from runs r group by r.device_id, r.run
          having extract(epoch from sum(r.ended_at - r.started_at)) >= minutes * 60) long);
    when 'idle' then
      return (with still as (
          select m.device_id, m.minute_at - row_number() over (partition by m.device_id order by m.minute_at) * interval '1 minute' as run
          from public.activity_minutes m where m.entity_id = customer and m.device_id = any (devices) and m.minute_at >= since and m.minute_at < until
            and m.state = 'idle')
        select count(*) from (select from still s group by s.device_id, s.run having count(*) > minutes) long);
    when 'late' then
      return (select count(*) filter (where d.first_at > d.shift_from + minutes * interval '1 minute')
          + count(*) filter (where d.last_at < d.shift_to - minutes * interval '1 minute')
        from public.daily_summaries d where d.entity_id = customer and d.person_id = any (people) and d.day = would_have_fired.day);
    when 'hours' then
      return (select count(distinct (m.device_id, m.person_id)) from public.activity_minutes m
        where m.entity_id = customer and m.device_id = any (devices) and m.minute_at >= since and m.minute_at < until and m.state = 'active'
          and app.in_hours((m.minute_at at time zone zone)::time, (trigger ->> 'from')::time, (trigger ->> 'to')::time));
    when 'usb' then
      return (select count(*) from public.usb_events e where trigger -> 'kinds' ? 'storage' and e.entity_id = customer and e.device_id = any (devices)
          and e.is_plugged_in and e.happened_at >= since and e.happened_at < until)
        + (select count(*) from public.print_jobs e where trigger -> 'kinds' ? 'printing' and e.entity_id = customer and e.device_id = any (devices)
          and e.printed_at >= since and e.printed_at < until)
        + (select count(*) from public.scan_events e where trigger -> 'kinds' ? 'scanning' and e.entity_id = customer and e.device_id = any (devices)
          and e.happened_at >= since and e.happened_at < until);
    when 'signin' then
      return (select count(*) from (select count(*) over (partition by e.device_id order by e.happened_at
            range between minutes * interval '1 minute' preceding and current row) as together
          from public.failed_signins e where e.entity_id = customer and e.device_id = any (devices) and e.happened_at >= since and e.happened_at < until) t
        where t.together = (trigger ->> 'tries')::int);
    when 'priv' then
      return (select count(*) from public.daily_summaries d where d.entity_id = customer and d.person_id = any (people)
        and d.day = would_have_fired.day and d.private_min > minutes);
    when 'clip' then
      return (select count(*) from public.clipboard_events e where e.entity_id = customer and e.device_id = any (devices) and e.happened_at >= since
        and e.happened_at < until and strpos(lower(e.copied_text), lower(trigger ->> 'what')) > 0);
    else
      return null;
  end case;
end $function$;
revoke all on function app.would_have_fired(uuid, uuid[], uuid[], text, jsonb) from public, anon, authenticated, service_role;

create function app.zone_of(person uuid, device uuid)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select l.time_zone from public.locations l
  where l.id = coalesce((select u.home_location_id from public.users u where u.id = person),
    (select p.location_id from public.devices p where p.id = device));
$function$;
revoke all on function app.zone_of(uuid, uuid) from public, anon, authenticated, service_role;

create or replace function public.alert_review(alert uuid, resolve boolean DEFAULT false, note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant public.users := app.need_right('alerts.decide');
  was public.alerts;
  said constant text := case when not resolve then app.typed('note', note, 1, 500) end;
  about text;
begin
  select a.* into was from public.alerts a where a.id = alert and a.id in (select s.id from app.alerts_i_see s) for no key update;
  if was.id is null then
    raise exception 'not_found';
  end if;
  about := concat_ws(' · ', (select t.name from app.alert_types t where t.type = was.type),
    coalesce((select app.full_name(u) from public.users u where u.id = was.person_id), (select p.number from public.devices p where p.id = was.device_id)));
  if resolve then
    -- A dispute has its own answer. Someone else may have been first.
    if was.state <> 'new' then
      raise exception 'changed';
    end if;
    update public.alerts a set state = 'resolved', resolved_by = me.id, resolved_at = now() where a.id = was.id;
    perform app.write_audit(me.entity_id, me.id, 'Alert resolved', 'alert', was.id, null, null, about);
  else
    if jsonb_array_length(was.notes) >= 50 then
      raise exception 'limit_reached';
    end if;
    update public.alerts a set notes = a.notes || jsonb_build_object('by', me.id, 'at', now(), 'text', said) where a.id = was.id;
    perform app.write_audit(me.entity_id, me.id, 'Alert note added', 'alert', was.id, null, null, about);
  end if;
end $function$;

create or replace function public.alerts_page(tab text, page integer, open_alert uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare
  me constant public.users := app.need_right('alerts.view');
  on_a_page constant int := 50;
  skipped constant bigint := (greatest(coalesce(page, 1), 1)::bigint - 1) * on_a_page;
  opened public.alerts;
  -- Known before the lists are planned, because someone who sees everyone needs another plan than someone who sees ten people.
  people constant uuid[] := array_remove(app.my_person_ids(), me.id);
  devices constant uuid[] := app.my_device_ids();
  budgets constant uuid[] := app.my_budget_project_ids();
  sees_money constant boolean := app.can('clients.view');
  gone constant text[] := app.gone_alert_types(me.entity_id);
begin
  select a.* into opened from app.alerts_i_see a where a.id = open_alert;
  return (
    -- The same three parts as app.alerts_i_see.
    with seen as not materialized (
      select a.id, a.state, a.fired_at from public.alerts a where a.entity_id = me.entity_id and a.person_id = any (people)
        and a.type <> all (gone)
      union all
      select a.id, a.state, a.fired_at from public.alerts a where a.entity_id = me.entity_id and a.person_id is null and a.device_id = any (devices)
      union all
      select a.id, a.state, a.fired_at from public.alerts a where a.entity_id = me.entity_id and a.person_id is null and a.device_id is null
        and (a.detail ->> 'project_id')::uuid = any (budgets) and (a.detail ->> 'by' = 'hours' or sees_money)
    ),
    counted as materialized (select s.state, count(*) as many from seen s group by s.state),
    disputes as materialized (select d.* from app.disputes_i_see(me) d),
    shown as (select s.id, s.fired_at from seen s where tab = 'all' or s.state = tab order by s.fired_at desc, s.id limit on_a_page offset skipped)
    select jsonb_build_object(
      'counts', (select jsonb_build_object('new', coalesce(sum(c.many) filter (where c.state = 'new'), 0),
        'disputed', coalesce(sum(c.many) filter (where c.state = 'disputed'), 0), 'resolved', coalesce(sum(c.many) filter (where c.state = 'resolved'), 0),
        'all', coalesce(sum(c.many), 0), 'disputes', (select count(*) from disputes)) from counted c),
      'alerts', (select coalesce(jsonb_agg(app.alert_line(a) order by s.fired_at desc, s.id), '[]') from shown s join public.alerts a on a.id = s.id),
      'disputes', case when tab = 'disputes' then (
        select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'number', d.number, 'comment', d.comment, 'state', d.state,
            'who', app.full_name(u), 'type', a.type,
            'detail', case when a.type = 'rule' then jsonb_build_object('rule', a.detail -> 'rule') end) order by d.state = 'waiting' desc, d.created_at desc, d.id), '[]')
          from (select x.* from disputes x order by x.state = 'waiting' desc, x.created_at desc, x.id limit on_a_page offset skipped) d
          join public.alerts a on a.id = d.alert_id join public.users u on u.id = a.person_id) else '[]' end,
      'open', case when opened.id is not null then app.alert_line(opened) || jsonb_build_object(
        'number', (select u.user_number from public.users u where u.id = opened.person_id),
        -- The day of a night shift is the one on which it began.
        'day', coalesce(opened.day, app.day_of(opened.person_id, opened.device_id, opened.fired_at)),
        'mode', app.mode_of(opened.person_id),
        'own_mode', (select u.mode_override is not null from public.users u where u.id = opened.person_id),
        'place', (select l.name || ' › ' || r.name from public.devices p join public.locations l on l.id = p.location_id
          join public.areas r on r.id = p.area_id where p.id = opened.device_id),
        'may_open_device', opened.device_id = any ((select app.my_device_ids())::uuid[]) and app.can('devices.view'),
        'send_to', (app.alert_rule(me.entity_id, opened.type)).send_to,
        'resolved_by', (select app.full_name(u) from public.users u where u.id = opened.resolved_by),
        'notes', (select coalesce(jsonb_agg(jsonb_build_object('by', app.full_name(u), 'at', n.value ->> 'at', 'text', n.value ->> 'text')
          order by n.ordinality), '[]') from jsonb_array_elements(opened.notes) with ordinality n
          join public.users u on u.entity_id = opened.entity_id and u.id = (n.value ->> 'by')::uuid)) end,
      'silences', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name) order by l.name), '[]')
        from public.alert_silences s join public.locations l on l.id = s.location_id
        where s.entity_id = me.entity_id and s.undone_at is null and s.day = app.today_at(l.id)
          and (l.id = me.home_location_id or l.id = any ((select app.my_location_ids())::uuid[]))),
      'home', (select jsonb_build_object('id', l.id, 'name', l.name) from public.locations l where l.id = me.home_location_id),
      'may_decide', app.can('alerts.decide')));
end $function$;

create or replace function public.banner_publish(session_hash text, request_id uuid, typed jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  before constant jsonb := app.answered_before(request_id);
  words constant text := trim(typed ->> 'message');
  everyone constant boolean := typed -> 'everyone' = 'true';
  chosen uuid[];
  made public.announcements;
begin
  if before is not null then
    return before ->> 'id';
  end if;
  perform app.need(char_length(words) between 3 and 300, 'message');
  -- Employees see it too (03-screens.md section 4). The notice on every device tells them what is recorded.
  perform app.need(words !~*
    '\m(monitor|surveil|spy|captur|screen ?shot|screen ?record|record(ing|ed)|live view|watch|track(ing|ed)|key ?(stroke|log))',
    'message_about_monitoring');
  perform app.need(pg_input_is_valid(typed ->> 'starts_on', 'date'), 'starts_on');
  perform app.need(pg_input_is_valid(typed ->> 'ends_on', 'date'), 'ends_on');
  perform app.need((typed ->> 'ends_on')::date >= greatest((typed ->> 'starts_on')::date, app.today()), 'ends_on');
  if not coalesce(everyone, false) then
    perform app.need(jsonb_typeof(typed -> 'customers') = 'array', 'customers');
    select array_agg(e.id order by e.name) into chosen
      from public.entities e where e.org_id in (select jsonb_array_elements_text(typed -> 'customers'));
    perform app.need(cardinality(chosen) = (
      select count(distinct c) from jsonb_array_elements_text(typed -> 'customers') c), 'customers');
  end if;
  insert into public.announcements (message, customers, starts_on, ends_on)
    values (words, chosen, (typed ->> 'starts_on')::date, (typed ->> 'ends_on')::date) returning * into made;
  perform app.write_platform_audit(session.admin_id, 'Banner published', null, made.message, null,
    jsonb_build_object('starts_on', made.starts_on, 'ends_on', made.ends_on,
      'customers', coalesce((select string_agg(e.name, ', ' order by e.name) from public.entities e where e.id = any (chosen)),
        'All customers')),
    host(session.ip), session.device);
  perform app.keep_answer(request_id, jsonb_build_object('id', made.id));
  return made.id;
end $function$;

create or replace function public.capture_list()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  customer constant uuid := app.my_entity_id();
  me constant uuid := app.my_user_id();
  people constant uuid[] := app.my_person_ids();
  my_devices constant uuid[] := app.my_device_ids();
  places constant uuid[] := app.my_location_ids();
begin
  if not app.can('capture.view') then
    raise exception 'forbidden';
  end if;
  return (
    with named as (
      select 'person' as level, u.id::text as target, trim(u.first_name || ' ' || u.last_name) as name, u.user_number as more,
          u.is_monitored and u.status <> 'deactivated' as open, u.id = me as own
        from public.users u where u.entity_id = customer and u.id = any (people)
      union all
      select 'device', p.id::text, p.number || ' · ' || p.windows_name, null, p.device_use is not null, app.is_device_of(p.id, me)
        from public.devices p where p.entity_id = customer and p.id = any (my_devices)
      union all
      select 'role', r.id::text, r.name, null, true, r.id = (select u.role_id from public.users u where u.id = me) from public.roles r where r.entity_id = customer
      union all
      select 'location', l.id::text, l.name, null, l.is_active, false from public.locations l
        where l.entity_id = customer and l.id = any (places)
      union all
      select 'company', k.use, null, null, true, false from unnest(array['personal', 'multi_user', 'shared']) k (use)
    ),
    listed as (
      select n.*, s.id, coalesce(s.shot_minutes, app.capture_default(n.target)) as minutes, coalesce(s.blur, false) as blur,
        coalesce(s.shots_off, false) as off
      from named n left join public.capture_settings s on s.entity_id = customer and s.level = n.level
        and coalesce(s.device_use, s.location_id::text, s.role_id::text, s.person_id::text, s.device_id::text) = n.target
      where n.level = 'company' or s.id is not null
    )
    select jsonb_build_object(
      'settings', (select jsonb_agg(jsonb_build_object('level', l.level, 'target', l.target, 'name', l.name, 'more', l.more,
          'minutes', l.minutes, 'blur', l.blur, 'off', l.off, 'own', l.own)
        order by array_position(array['person', 'device', 'role', 'location', 'company'], l.level),
          case when l.level = 'company' then array_position(array['personal', 'multi_user', 'shared'], l.target) end,
          lower(l.name), l.more)
        from listed l),
      'choices', case when app.can('capture.manage') then (
        select coalesce(jsonb_agg(jsonb_build_object('level', n.level, 'target', n.target, 'name', n.name, 'more', n.more)
          order by n.level, lower(n.name), n.more), '[]')
        from named n where n.level <> 'company' and n.open and not n.own
          and not exists (select from listed l where l.level = n.level and l.target = n.target)) end));
end $function$;

create or replace function public.capture_now(session uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  live constant public.live_view_sessions := app.my_live(session);
  watched constant public.devices := (select p from public.devices p where p.id = live.device_id);
  screen constant int := (select l.screen_no from app.live_links l where l.session_id = live.id);
  asked int;
begin
  if (app.capture_for(watched, live.person_id)).shots_off then
    raise exception 'invalid' using detail = 'off';
  elsif (select count(*) >= 16 from app.asked_shots a where a.device_id = watched.id and a.done_at is null
    and a.asked_at > now() - interval '3 minutes') then
    raise exception 'limit_reached';
  end if;
  insert into app.asked_shots (device_id, session_id, person_id, area_id, screen_no)
    select watched.id, live.id, live.person_id, live.area_id, n
    from generate_series(greatest(1, screen), case when screen = 0 then app.screens_of(watched) else screen end) n;
  get diagnostics asked = row_count;
  perform app.write_audit(live.entity_id, live.viewer_id, 'Live view', 'device', watched.id, null, null,
    format('On-demand screenshot of %s', watched.number));
  return asked;
end $function$;

create or replace function public.capture_remove(level text, target text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant public.users := app.need_right('capture.manage');
  named constant text := app.capture_target(me, level, target);
  was public.capture_settings;
begin
  if level = 'company' then
    raise exception 'invalid: level';
  end if;
  perform from public.entities e where e.id = me.entity_id for no key update;
  delete from public.capture_settings s where s.entity_id = me.entity_id and s.level = capture_remove.level
    and coalesce(s.location_id::text, s.role_id::text, s.person_id::text, s.device_id::text) = target returning s.* into was;
  if was.id is null then
    raise exception 'not_found';
  end if;
  perform app.write_audit(me.entity_id, me.id, 'Capture setting removed', 'capture_setting', was.id, app.capture_words(was),
    null, named);
end $function$;

create or replace function public.capture_save(level text, target text, shot_minutes integer, blur boolean, shots_off boolean, adding boolean DEFAULT NULL::boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant public.users := app.need_right('capture.manage');
  named constant text := app.capture_target(me, level, target);
  was public.capture_settings;
  now_is public.capture_settings;
begin
  if shot_minutes is null or shot_minutes <> all (array[1, 2, 5, 10, 15, 20, 30, 45, 60, 90, 120, 150, 180, 210, 240]) then
    raise exception 'invalid: minutes';
  end if;
  -- One at a time for each customer.
  perform from public.entities e where e.id = me.entity_id for no key update;
  select s.* into was from public.capture_settings s where s.entity_id = me.entity_id and s.level = capture_save.level
    and coalesce(s.device_use, s.location_id::text, s.role_id::text, s.person_id::text, s.device_id::text) = target;
  if adding and was.id is not null then
    raise exception 'duplicate';
  elsif not adding and was.id is null and level <> 'company' then
    raise exception 'not_found';
  end if;
  if was.id is null then
    insert into public.capture_settings (entity_id, level, device_use, location_id, role_id, person_id, device_id, shot_minutes, blur,
        shots_off)
      values (me.entity_id, level, case when level = 'company' then target end,
        case when level = 'location' then target::uuid end, case when level = 'role' then target::uuid end,
        case when level = 'person' then target::uuid end, case when level = 'device' then target::uuid end,
        shot_minutes, coalesce(blur, false), coalesce(shots_off, false))
      returning * into now_is;
  else
    update public.capture_settings s set shot_minutes = capture_save.shot_minutes, blur = coalesce(capture_save.blur, false),
      shots_off = coalesce(capture_save.shots_off, false) where s.id = was.id returning * into now_is;
  end if;
  if app.capture_words(was) is distinct from app.capture_words(now_is) then
    perform app.write_audit(me.entity_id, me.id, 'Capture setting changed', 'capture_setting', now_is.id,
      app.capture_words(was), app.capture_words(now_is), named);
  end if;
end $function$;

create or replace function public.checklist()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant public.users := app.need_right('masters.manage');
begin
  return (
    select jsonb_object_agg(step, done or step = any (e.checklist_ticked))
    from public.entities e, lateral (values
      ('locations', exists (select from public.locations l where l.entity_id = e.id and l.is_active)),
      ('areas', exists (select from public.locations l where l.entity_id = e.id and l.is_active) and not exists (
        select from public.locations l where l.entity_id = e.id and l.is_active and not exists (
          select from public.areas a where a.location_id = l.id))),
      ('teams', exists (select from public.teams t where t.entity_id = e.id)),
      -- The first person is the Super Admin, who came with the company.
      ('users', (select count(*) > 1 from public.users u where u.entity_id = e.id and u.status <> 'deactivated')),
      ('profile', exists (select from public.productivity_items i where i.entity_id = e.id)),
      ('program', exists (select from public.devices p where p.entity_id = e.id))) steps (step, done)
    where e.id = me.entity_id and (step not in ('profile', 'program') or app.has_bought(e.id, 'monitoring')));
end $function$;

create or replace function public.checks_page(on_day date, show text, page integer, per_page integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant public.users := app.need_check_right('checks.view');
  readable constant uuid[] := app.my_person_ids();
  seen constant uuid[] := array(select app.task_ids_seen_by(me.id));
  size constant int := least(greatest(per_page, 1), 1000);
begin
  perform app.need(show in ('open', 'accepted', 'fine', 'all'), 'show');
  return (
    with found as materialized (select f.* from app.found_on(me, on_day) f),
    shown as (
      select f.*, row_number() over (order by f.started_at, f.who, f.person_id, f.name) as place
      from found f where checks_page.show in ('all', f.kept)
    ),
    people as (
      select u from public.users u where u.entity_id = me.entity_id and u.id = any (readable) and u.id <> me.id
        and u.status = 'active' and (app.work_person(u.id)).id is not null
    )
    select jsonb_build_object('open', (select count(*) from found f where f.is_open),
      'any', exists (select from found), 'found', (select count(*) from shown),
      'long', e.check_long_minutes, 'short', e.check_short_minutes, 'is_on', e.task_check_on,
      'off_for', (select count(*) from people p where not app.is_checked(p.u)),
      'no_list', (
        select count(distinct e.task_id) from public.timer_entries e join public.tasks t on t.id = e.task_id
        where e.entity_id = me.entity_id and e.started_at > on_day::timestamptz - interval '2 days'
          and e.started_at < on_day::timestamptz + interval '3 days' and e.person_id = any (readable) and e.person_id <> me.id
          and app.day_of(e.person_id, null, e.started_at) = on_day and e.task_id = any (seen) and app.expected_on(t) = '{}'),
      'has_devices', exists (select from people p where (p.u).is_monitored and exists (select from app.devices_of((p.u).id))),
      'may_decide', app.can('checks.decide'), 'may_edit_time', app.can('timesheets.decide'),
      'lines', (select coalesce(jsonb_agg(s.line || jsonb_build_object('who', s.who, 'code', s.code, 'title', s.title,
            'may_add', s.is_open and s.name is not null and app.can('checks.decide') and exists (select from public.tasks t
              where t.id = s.task_id and t.archived_at is null and app.edits_task(me, t)))
          order by s.place), '[]')
        from shown s where s.place > (greatest(page, 1) - 1) * size and s.place <= greatest(page, 1) * size))
    from public.entities e where e.id = me.entity_id);
end $function$;

create or replace function public.console_rollout(session_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  session constant public.platform_sessions := app.console_reader(session_hash);
  rollout constant public.program_rollouts := app.this_rollout();
begin
  if rollout.id is null then
    return null;
  end if;
  return to_jsonb(rollout) || to_jsonb(app.count_rollout(rollout)) || jsonb_build_object(
    'clean_since', app.clean_since(rollout),
    'chosen', (select count(*) from app.rollout_devices c where c.rollout_id = rollout.id),
    'versions', (
      select coalesce(jsonb_agg(to_jsonb(v) order by v.devices desc, v.version), '[]') from (
        select p.program_version as version, count(*) as devices from public.devices p join public.entities e on e.id = p.entity_id
        where e.status <> 'cancelled' and p.removed_at is null group by 1) v));
end $function$;

create or replace function public.console_seat_requests(session_hash text, page integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  session constant public.platform_sessions := app.console_reader(session_hash);
begin
  return jsonb_build_object('total', (select count(*) from public.seat_requests), 'rows', (
    select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'number', r.number, 'customer_id', e.id, 'customer', e.name,
      'device_seats', r.device_seats, 'work_seats', r.work_seats, 'paid_device_seats', term.device_seats, 'paid_work_seats', term.work_seats,
      'state', r.state, 'asked_at', r.created_at, 'decided_at', r.decided_at)
      order by r.state = 'waiting' desc, r.created_at desc, r.id), '[]')
    from (select * from public.seat_requests order by state = 'waiting' desc, created_at desc, id
      limit 50 offset (greatest(page, 1) - 1) * 50) r
    join public.entities e on e.id = r.entity_id
    left join lateral app.current_term(e.id) term on true));
end $function$;

create or replace function public.console_usage(session_hash text, page integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  session constant public.platform_sessions := app.console_reader(session_hash);
begin
  return (
    with counted as (
      select e.id, e.name, coalesce(term.device_seats, 0) as device_seats, coalesce(term.work_seats, 0) as work_seats,
        (select count(*) from public.users u
          where u.entity_id = e.id and u.has_work_login and u.status in ('invited', 'active')) as work_used,
        (select count(*) from public.devices p where p.entity_id = e.id and p.seat_state = 'ok') as devices_used,
        (select count(*) from public.devices p where p.entity_id = e.id and p.seat_state = 'ok'
          and p.last_seen_at > now() - interval '1 day') as devices_reporting,
        (select coalesce(jsonb_agg(jsonb_build_object('version', v.program_version, 'devices', v.devices)
            order by v.program_version), '[]')
          from (select p.program_version, count(*) as devices from public.devices p
            where p.entity_id = e.id and p.seat_state = 'ok' group by p.program_version) v) as versions,
        (select u.storage_bytes from public.usage_events u where u.entity_id = e.id order by u.day desc limit 1)
          as storage_bytes,
        (select sum(m.live_view_minutes) from public.usage_events m
          where m.entity_id = e.id and m.day >= date_trunc('month', app.today())) as live_view_minutes
      from public.entities e
      left join lateral app.current_term(e.id) term on true
      where e.id in (select app.counted_customers()) and e.status <> 'cancelled'
    ), one_page as (
      select * from counted order by name, id limit 50 offset (greatest(page, 1) - 1) * 50
    )
    select jsonb_build_object(
      'total', (select count(*) from counted),
      'totals', (
        select jsonb_build_object('customers', count(*), 'device_seats', coalesce(sum(device_seats), 0),
          'devices_used', coalesce(sum(devices_used), 0), 'work_seats', coalesce(sum(work_seats), 0), 'work_used', coalesce(sum(work_used), 0),
          'devices_reporting', coalesce(sum(devices_reporting), 0), 'storage_bytes', sum(storage_bytes),
          'live_view_minutes', sum(live_view_minutes)) from counted),
      'rows', (select coalesce(jsonb_agg(to_jsonb(p) - 'id' order by p.name, p.id), '[]') from one_page p)));
end $function$;

create or replace function public.customer_create(session_hash text, request_id uuid, typed jsonb, link_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  before constant jsonb := app.answered_before(request_id);
  new_email constant text := lower(trim(typed ->> 'email'));
  plan public.subscriptions;
  months int;
  starts_on date;
  confirmed_on date;
  customer uuid;
  place uuid;
  inside uuid;
  person uuid;
begin
  if before is not null then
    return before || '{"repeated": true}';
  end if;
  perform app.need(char_length(trim(typed ->> 'name')) between 2 and 120, 'name');
  perform app.need(char_length(trim(typed ->> 'short_name')) between 2 and 40, 'short_name');
  perform app.need(typed ->> 'months' ~ '^[0-9]{1,2}$' and (typed ->> 'months')::int between 1 and 60, 'months');
  perform app.need(pg_input_is_valid(typed ->> 'starts_on', 'date'), 'starts_on');
  perform app.need(char_length(trim(typed ->> 'first_name')) between 1 and 50, 'first_name');
  perform app.need(char_length(trim(coalesce(typed ->> 'last_name', ''))) <= 50, 'last_name');
  perform app.need(new_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(new_email) <= 254, 'email');
  perform app.need(typed ->> 'phone' ~ '^\+[1-9][0-9]{6,14}$', 'phone');
  perform app.need(char_length(trim(typed ->> 'location')) between 2 and 120, 'location');
  perform app.need(char_length(trim(typed ->> 'area')) between 2 and 120, 'area');
  -- Nobody is monitored before the customer has confirmed in writing that it may (06-build-plan.md DC-5).
  perform app.need(pg_input_is_valid(typed ->> 'basis_confirmed_on', 'date'), 'basis_confirmed_on');
  confirmed_on := typed ->> 'basis_confirmed_on';
  perform app.need(confirmed_on <= app.today(), 'basis_confirmed_on');
  perform app.need(char_length(trim(typed ->> 'basis_confirmed_by')) between 2 and 120, 'basis_confirmed_by');
  months := typed ->> 'months';
  starts_on := typed ->> 'starts_on';
  plan := app.plan_from(typed, months >= 12);
  if exists (select from public.user_logins where email = new_email) then
    raise exception 'duplicate: email';
  end if;

  insert into public.entities (org_id, name, short_name, support_name, support_email, support_phone,
      monitoring_basis_confirmed_on, monitoring_basis_confirmed_by)
    values (app.new_org_id(), trim(typed ->> 'name'), trim(typed ->> 'short_name'),
      trim(concat_ws(' ', trim(typed ->> 'first_name'), trim(typed ->> 'last_name'))), new_email, typed ->> 'phone',
      confirmed_on, trim(typed ->> 'basis_confirmed_by'))
    returning id into customer;
  perform app.create_default_roles(customer);
  insert into public.locations (entity_id, name, short_name)
    values (customer, trim(typed ->> 'location'), left(trim(typed ->> 'location'), 12)) returning id into place;
  insert into public.areas (entity_id, location_id, name)
    values (customer, place, trim(typed ->> 'area')) returning id into inside;
  insert into public.users (entity_id, user_number, first_name, last_name, role_id, home_location_id, area_id,
      is_monitored, has_work_login)
    select customer, app.new_user_number(), trim(typed ->> 'first_name'), trim(coalesce(typed ->> 'last_name', '')), r.id,
      place, inside, false, plan.plan <> 'monitoring'
    from public.roles r where r.entity_id = customer and r.base = 'super_admin'
    returning id into person;
  insert into public.user_logins (entity_id, user_id, username, email)
    values (customer, person, app.free_username(new_email), new_email);
  insert into public.subscriptions (entity_id, plan, device_seats, work_seats, price, device_price, work_price, discount_percent,
      currency, term_start, term_end)
    values (customer, plan.plan, plan.device_seats, plan.work_seats, plan.price, plan.device_price, plan.work_price,
      plan.discount_percent, plan.currency, starts_on, (starts_on + make_interval(months => months))::date - 1);
  perform app.create_invitation(person, link_hash, null);
  perform app.write_both_audits(session, customer, 'Customer created', null, null, app.term_details(app.current_term(customer)));
  return app.keep_answer(request_id, jsonb_build_object('id', customer, 'email', new_email,
    'first_name', trim(typed ->> 'first_name'), 'company', trim(typed ->> 'name'),
    'below_lowest', app.below_lowest(plan), 'repeated', false));
exception
  when unique_violation then
    -- The same email or username, saved by someone else at this very moment.
    raise exception 'duplicate: email';
end $function$;

create or replace function public.customer_renew(session_hash text, request_id uuid, customer uuid, months integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  before constant jsonb := app.answered_before(request_id);
  company constant public.entities := app.held_customer(customer);
  last_one public.subscriptions;
  next_one public.subscriptions;
  discount numeric;
begin
  if before is not null then
    return before;
  end if;
  perform app.need(months between 1 and 60, 'months');
  select * into last_one from public.subscriptions where entity_id = company.id and status = 'active'
    order by term_start desc limit 1;
  if last_one.id is null then
    raise exception 'not_found';
  end if;
  -- The prices stay as they were agreed. The yearly discount follows the length of the new term.
  discount := case
    when last_one.price = 'custom' or months < 12 then 0
    when app.is_yearly(last_one.term_start, last_one.term_end) then last_one.discount_percent
    else (select yearly_discount_percent from public.platform_settings) end;
  insert into public.subscriptions (entity_id, plan, device_seats, work_seats, price, device_price, work_price, discount_percent,
      currency, term_start, term_end)
    values (company.id, last_one.plan, last_one.device_seats, last_one.work_seats, last_one.price, last_one.device_price,
      last_one.work_price, discount, last_one.currency, last_one.term_end + 1,
      (last_one.term_end + 1 + make_interval(months => months))::date - 1)
    returning * into next_one;
  perform app.write_both_audits(session, company.id, 'Subscription renewed', null, null, app.term_details(next_one));
  return app.keep_answer(request_id, jsonb_build_object('term_end', next_one.term_end));
end $function$;

create or replace function public.customer_update_plan(session_hash text, request_id uuid, customer uuid, typed jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  before constant jsonb := app.answered_before(request_id);
  company constant public.entities := app.held_customer(customer);
  now_or_next constant public.subscriptions := app.current_term(company.id);
  was public.subscriptions;
  changed public.subscriptions;
  plan public.subscriptions;
begin
  if before is not null then
    return before;
  end if;
  if now_or_next.id is null then
    raise exception 'not_found';
  end if;
  -- A term that was renewed early changes too, or the old plan would come back with it.
  for was in
    select * from public.subscriptions where entity_id = company.id and status = 'active'
      and term_start >= now_or_next.term_start order by term_start
  loop
    plan := app.plan_from(typed, app.is_yearly(was.term_start, was.term_end));
    update public.subscriptions set plan = plan.plan, device_seats = plan.device_seats, work_seats = plan.work_seats,
      price = plan.price, device_price = plan.device_price, work_price = plan.work_price,
      discount_percent = plan.discount_percent
      where id = was.id returning * into changed;
    perform app.write_both_audits(
      session, company.id, 'Plan changed', null, app.term_details(was), app.term_details(changed));
  end loop;
  return app.keep_answer(request_id, jsonb_build_object('below_lowest', app.below_lowest(plan)));
end $function$;

create or replace function public.defaults_save(changes jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant public.users := app.need_right('company.manage');
  box text;
  was jsonb;
  now_is jsonb;
begin
  if jsonb_typeof(changes) is distinct from 'object' then
    raise exception 'invalid';
  end if;
  perform from public.entities c where c.id = me.entity_id for no key update;
  was := public.company_defaults();
  now_is := was || changes;
  for box in select jsonb_object_keys(changes) loop
    if not was ? box or not app.has_bought(me.entity_id, variadic app.default_modules(box)) then
      raise exception 'invalid: %', box;
    end if;
  end loop;
  perform app.number_between(now_is, 'idle_after', 1, 60);
  perform app.number_between(now_is, 'private_limit', 10, 240);
  perform app.number_between(now_is, 'timer_safety', 1, 24);
  perform app.number_between(now_is, 'check_long', 1, 120);
  perform app.number_between(now_is, 'check_short', 1, 60);
  if app.number_between(now_is, 'rounding', 0, 15) not in (0, 5, 10, 15) then
    raise exception 'invalid: rounding';
  end if;
  foreach box in array '{discard_idle,timer_pause,check_on,self_report,day_report}'::text[] loop
    if jsonb_typeof(now_is -> box) <> 'boolean' then
      raise exception 'invalid: %', box;
    end if;
  end loop;
  if coalesce(now_is ->> 'reporting_chain', '') not in ('whole', 'direct') then
    raise exception 'invalid: reporting_chain';
  end if;
  if now_is = was then
    return;
  end if;

  update public.entities c set idle_after_minutes = (now_is ->> 'idle_after')::int,
    private_limit_minutes = (now_is ->> 'private_limit')::int, reporting_chain = now_is ->> 'reporting_chain',
    timer_idle_pause = (now_is ->> 'timer_pause')::boolean, timer_safety_hours = (now_is ->> 'timer_safety')::int,
    task_check_on = (now_is ->> 'check_on')::boolean, check_long_minutes = (now_is ->> 'check_long')::int,
    check_short_minutes = (now_is ->> 'check_short')::int, self_report_on = (now_is ->> 'self_report')::boolean,
    day_report_on = (now_is ->> 'day_report')::boolean
    where c.id = me.entity_id;
  if (now_is -> 'discard_idle', now_is -> 'rounding') is distinct from (was -> 'discard_idle', was -> 'rounding') then
    insert into public.time_rules (entity_id, discard_idle, rounding_minutes)
      values (me.entity_id, (now_is ->> 'discard_idle')::boolean, (now_is ->> 'rounding')::int);
    -- Today is worked out again. A day that was over keeps the rule it had, so one too many does no harm.
    insert into app.days_to_sum (entity_id, person_id, device_id, day)
      select d.entity_id, d.person_id, d.device_id, d.day from public.daily_summaries d
      where d.entity_id = me.entity_id and d.day >= (now() at time zone 'UTC')::date - 1;
  end if;
  for box in select jsonb_object_keys(changes) loop
    if was -> box <> now_is -> box then
      perform app.write_audit(me.entity_id, me.id, 'Setting changed', 'company', me.entity_id,
        app.default_in_words(box, was ->> box), app.default_in_words(box, now_is ->> box));
    end if;
  end loop;
end $function$;

create function public.device_check_in(device_key text, settings_version integer, program_version text, device_clock timestamp with time zone, account jsonb DEFAULT NULL::jsonb, unsent_since timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  device public.devices := app.device_of_key(device_key);
  account_now uuid;
  settings_now jsonb;
  commands jsonb;
  timer jsonb := '{}';
begin
  if device_clock is null or coalesce(char_length(trim(program_version)), 0) not between 1 and 40 then
    raise exception 'invalid';
  end if;
  account_now := app.account_in_use(device, case when app.may_record(device) then account end);
  device.program_version := trim(device_check_in.program_version);
  settings_now := app.device_settings(device);
  update public.devices p set
    last_seen_at = now(),
    program_version = trim(device_check_in.program_version),
    -- A clock can be thousands of years wrong. Ten years either way says enough.
    clock_offset_seconds = greatest(-315360000, least(315360000, extract(epoch from device_clock - clock_timestamp())))::int,
    unsent_since = case when device_check_in.unsent_since is not null then
      greatest(least(device_check_in.unsent_since, now()), now() - interval '30 days') end,
    signed_in_account_id = account_now,
    settings = settings_now,
    settings_version = p.settings_version + (settings_now is distinct from p.settings)::int
    where p.id = device.id
    returning * into device;
  -- Once an hour is enough to tell which keys are in use.
  update public.device_keys k set last_used_at = now()
    where k.device_id = device.id and k.cancelled_at is null and coalesce(k.last_used_at < now() - interval '1 hour', true);
  commands := app.commands_for(device);
  if jsonb_path_exists(settings_now, '$.**.noTimer') then
    timer := jsonb_build_object('timer_running', app.timer_runs(coalesce(device.person_id,
      (select a.person_id from public.device_accounts a where a.id = account_now))));
  end if;
  return jsonb_build_object(
    'server_time', clock_timestamp(),
    'wake_channel', app.wake_channel(device.id),
    'settings', case when device_check_in.settings_version is distinct from device.settings_version then
      jsonb_build_object('version', device.settings_version) || settings_now end)
    || case when commands = '[]' then '{}' else jsonb_build_object('commands', commands) end || timer;
end $function$;
revoke all on function public.device_check_in(text, integer, text, timestamp with time zone, jsonb, timestamp with time zone) from public, anon, authenticated, service_role;
grant execute on function public.device_check_in(text, integer, text, timestamp with time zone, jsonb, timestamp with time zone) to anon;

create or replace function public.device_clip_link(device_key text, recording uuid, started_at timestamp with time zone, account text, seconds integer, screen_no integer, bytes integer, fire uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  device constant public.devices := app.device_of_key(device_key);
  clip public.recordings;
  ended_at timestamptz;
  known app.uploads;
  fired public.rule_fires;
begin
  if (app.hit('files ' || device.id, 1500, interval '1 hour', interval '10 minutes')).wait_seconds > 0 then
    raise exception 'limit_reached';
  end if;
  select * into clip from public.recordings r where r.entity_id = device.entity_id and r.device_id = device.id and r.id = recording;
  if clip.id is null and fire is not null then
    select f.* into fired from public.rule_fires f where f.entity_id = device.entity_id and f.device_id = device.id and f.sent_id = fire for no key update;
    -- As for a screenshot: no clip of someone whose screenshots are off, and 2 minutes to hear of it.
    if (select bool_and((app.capture_at(device, fired.person_id, moment)).shots_off)
        from unnest(array[device_clip_link.started_at, device_clip_link.started_at - interval '2 minutes']) moment) then
      raise exception 'invalid';
    end if;
    clip := app.clip_of_rule(device, fired, recording, device_clip_link.started_at, seconds, screen_no);
  end if;
  if clip.state = 'saved' then
    return '{"done": true}';
  end if;
  ended_at := least(now(), device_clip_link.started_at + seconds * interval '1 second');
  if clip.told_at is null or not app.may_record(device)
    -- The device may not have heard that less would do, and it ends with a whole picture.
    or not coalesce(seconds between 1 and clip.told_seconds + 10
      and screen_no between 1 and 16 and bytes between 1 and 200000000
      and device_clip_link.started_at between clip.asked_at - interval '1 minute' and clip.told_at + interval '11 minutes'
      and device_clip_link.started_at <= now() + interval '1 minute' and clip.asked_at > now() - interval '10 days', false)
    or not app.is_of_clip(clip, account, device_clip_link.started_at) or not app.is_of_clip(clip, account, ended_at)
    or app.is_spoiled(clip, device_clip_link.started_at, seconds) then
    raise exception 'invalid';
  end if;
  insert into app.uploads as u (device_id, media_id, kind, file_path, row)
    values (device.id, clip.id, 'recording', app.new_path(device.entity_id, device.id, device_clip_link.started_at, 'mp4'),
      jsonb_build_object('started_at', device_clip_link.started_at, 'seconds', seconds, 'screen_no', screen_no, 'bytes', bytes))
    on conflict on constraint uploads_device_id_media_id_key do update set row = excluded.row where u.done_at is null
    returning * into known;
  if known.id is null then
    -- It arrived, and then it had to go.
    raise exception 'invalid';
  end if;
  return jsonb_build_object('done', false, 'path', known.file_path);
end $function$;

create function public.device_enrol(request_id uuid, enrolment_code text, device_name text, windows_version text, program_version text, identity jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  customer uuid;
  device public.devices;
  told text[];
  like_it record;
  new_key constant text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  if request_id is null
    or coalesce(char_length(trim(device_name)), 0) not between 1 and 120
    or coalesce(char_length(trim(windows_version)), 0) not between 1 and 40
    or coalesce(char_length(trim(program_version)), 0) not between 1 and 40
  then
    raise exception 'invalid';
  end if;
  select c.entity_id into customer
  from public.enrolment_codes c join public.entities e on e.id = c.entity_id
  where c.code_hash = app.fingerprint(enrolment_code) and c.cancelled_at is null and e.status <> 'cancelled';
  if customer is null then
    raise exception 'expired';
  end if;

  -- One join at a time for each customer, so the same request sent twice at once can't make two devices.
  perform pg_advisory_xact_lock(hashtextextended('join ' || customer, 0));
  select * into device from public.devices p where p.entity_id = customer and p.enrol_request_id = request_id for update;
  if device.id is null then
    -- An installer that fell into the wrong hands can't fill the list without end. The program tries again later.
    if (select count(*) >= 500 from public.devices p
      where p.entity_id = customer and p.created_at > now() - interval '1 hour')
    then
      raise exception 'limit_reached';
    end if;
    insert into public.devices (entity_id, sequence, windows_name, windows_version, program_version, enrol_request_id)
      values (customer, app.next_number(customer, 'device'), trim(device_name), trim(device_enrol.windows_version),
        trim(device_enrol.program_version), request_id)
      returning * into device;
    perform app.write_audit(customer, null, 'Device joined', 'device', device.id, null, null, device.number, 'system');
    -- Whether it is the company's own device isn't known yet, so its parts are only compared here, and not kept.
    told := app.machine_parts(customer, identity);
    if cardinality(array_remove(told, null)) > 0 then
      perform app.hold_seats(customer);
      -- Putting Windows on it afresh takes longer than this.
      like_it := app.find_machine(customer, told, '{}', now() - interval '10 minutes');
      if like_it.sure is not null then
        perform app.is_machine(device, like_it.sure, null);
      else
        update public.devices p set maybe_machine_id = like_it.maybe,
            machine_id = case when like_it.found = 0 or like_it.maybe is not null then (app.new_machine(customer)).id end
          where p.id = device.id;
      end if;
    end if;
  elsif device.last_seen_at is not null
    or exists (select from public.device_keys k where k.device_id = device.id and k.cancelled_by is not null)
  then
    -- The device already has its key, so this is someone else. Or an Admin cancelled it.
    raise exception 'expired';
  else
    -- The reply was lost. The key in it was never used, so it stops working.
    update public.device_keys k set cancelled_at = now() where k.device_id = device.id and k.cancelled_at is null;
  end if;
  insert into public.device_keys (entity_id, device_id, key_hash) values (customer, device.id, app.fingerprint(new_key));
  return jsonb_build_object('device_key', new_key);
end $function$;
revoke all on function public.device_enrol(uuid, text, text, text, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.device_enrol(uuid, text, text, text, text, jsonb) to anon;

create or replace function public.device_live_answer(device_key text, session uuid, account text, offer_no integer DEFAULT NULL::integer, answer text DEFAULT NULL::text, refused text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  device constant public.devices := app.device_of_key(device_key);
  live public.live_view_sessions;
begin
  if (app.hit('live ' || device.id, 20000, interval '1 hour', interval '10 minutes')).wait_seconds > 0 then
    raise exception 'limit_reached';
  elsif refused is not null and refused not in ('person', 'private', 'locked', 'notice', 'no_video')
    or refused is null and not coalesce(answer like 'v=0%' and char_length(answer) <= 20000 and offer_no > 0, false) then
    raise exception 'invalid';
  end if;
  live := app.live_of_device(device, session, account);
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
end $function$;

create or replace function public.device_live_pictures(device_key text, session uuid, account text, sent jsonb DEFAULT '[]'::jsonb, pictures jsonb DEFAULT '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  device constant public.devices := app.device_of_key(device_key);
  live public.live_view_sessions;
  link app.live_links;
begin
  if (app.hit('live ' || device.id, 20000, interval '1 hour', interval '10 minutes')).wait_seconds > 0 then
    raise exception 'limit_reached';
  end if;
  perform app.check_list(coalesce(sent, '[]'), 16, false);
  perform app.check_list(coalesce(pictures, '[]'), 16, false);
  if exists (select from jsonb_array_elements(coalesce(pictures, '[]')) p
    where not coalesce(app.whole_number(p, 'screen') between 1 and 16 and app.whole_number(p, 'bytes') between 1 and 2000000, false)) then
    raise exception 'invalid';
  end if;
  live := app.live_of_device(device, session, account);
  if live.id is null then
    return '{"go_on": false}';
  elsif app.is_private(device.id, device.entity_id, now()) then
    perform app.end_live(live.id, 'private');
    return '{"go_on": false}';
  end if;
  select * into link from app.live_links l where l.session_id = live.id;
  if not link.is_video and (app.capture_for(device, live.person_id)).shots_off then
    perform app.end_live(live.id, 'off');
    return '{"go_on": false}';
  end if;
  update app.live_pictures p set taken_at = greatest(p.taken_at, least(now(), app.moment(s, 'at')))
    from jsonb_array_elements(coalesce(sent, '[]')) s
    where p.session_id = live.id and p.screen_no = app.whole_number(s, 'screen');
  insert into app.live_pictures (session_id, screen_no, file_path)
    select distinct live.id, app.whole_number(p, 'screen'), app.new_path(device.entity_id, device.id, now(), 'webp')
    from (select distinct on (app.whole_number(p, 'screen')) p from jsonb_array_elements(coalesce(pictures, '[]')) p) d (p)
    where not link.is_video and (link.screen_no = 0 or link.screen_no = app.whole_number(p, 'screen'))
    on conflict do nothing;
  return jsonb_build_object('go_on', true, 'places', (
    select coalesce(jsonb_agg(jsonb_build_object('screen', l.screen_no, 'path', l.file_path, 'bytes', app.whole_number(p, 'bytes'))
      order by l.screen_no), '[]')
    from jsonb_array_elements(coalesce(pictures, '[]')) p
    join app.live_pictures l on l.session_id = live.id and l.screen_no = app.whole_number(p, 'screen')
    where not link.is_video and (link.screen_no = 0 or link.screen_no = l.screen_no)));
end $function$;

create or replace function public.device_media_done(device_key text, media_id uuid, screen_text text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  device constant public.devices := app.device_of_key(device_key);
  said constant text := left(screen_text, 20000);
  known app.uploads;
  shot public.screenshots;
  film public.recordings;
  clip public.recordings;
  page public.print_pages;
begin
  select * into known from app.uploads u where u.device_id = device.id and u.media_id = device_media_done.media_id for update;
  if known.id is null then
    return '{"saved": false}';
  elsif known.done_at is not null then
    return '{"saved": true}';
  end if;
  if known.kind = 'recording' then
    film := jsonb_populate_record(null::public.recordings, known.row);
    select * into clip from public.recordings r where r.entity_id = device.entity_id and r.id = known.media_id for update;
    if app.is_spoiled(clip, film.started_at, film.seconds) then
      raise exception 'invalid';
    end if;
    -- Also one that had been given up as failed.
    update public.recordings r set state = 'saved', device_offline = false, started_at = film.started_at, seconds = film.seconds,
        screen_no = film.screen_no, file_path = known.file_path, bytes = film.bytes, screen_text = said
      where r.id = clip.id;
  elsif known.kind = 'page' then
    page := jsonb_populate_record(null::public.print_pages, known.row);
    -- The job is gone when it turned out to be from Private time.
    perform from public.print_jobs j where j.entity_id = device.entity_id and j.id = page.print_job_id for key share;
    if not found then
      raise exception 'invalid';
    end if;
    insert into public.print_pages (entity_id, print_job_id, page_no, file_path, bytes)
      values (device.entity_id, page.print_job_id, page.page_no, known.file_path, page.bytes) on conflict do nothing;
    if not found then
      insert into app.old_files (path, delete_after) values (known.file_path, now() + interval '10 minutes') on conflict do nothing;
    end if;
  else
    shot := jsonb_populate_record(null::public.screenshots, known.row);
    if app.is_private(device.id, device.entity_id, shot.taken_at) then
      raise exception 'invalid';
    end if;
    insert into public.screenshots (id, entity_id, device_id, person_id, location_id, area_id, taken_at, screen_no, file_path,
        thumb_path, bytes, reason, is_blurred, screen_text, rule_id)
      values (known.id, device.entity_id, device.id, shot.person_id, shot.location_id, shot.area_id, shot.taken_at, shot.screen_no,
        known.file_path, known.thumb_path, shot.bytes, shot.reason, shot.is_blurred, case when not shot.is_blurred then said end, shot.rule_id);
  end if;
  update app.uploads u set done_at = now() where u.id = known.id;
  return '{"saved": true}';
end $function$;

create or replace function public.device_page_link(device_key text, media_id uuid, print_id uuid, page_no integer, bytes integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  device constant public.devices := app.device_of_key(device_key);
  job public.print_jobs;
  known app.uploads;
begin
  if (app.hit('files ' || device.id, 1500, interval '1 hour', interval '10 minutes')).wait_seconds > 0 then
    raise exception 'limit_reached';
  end if;
  select * into job from public.print_jobs j where j.entity_id = device.entity_id and j.device_id = device.id and j.sent_id = print_id;
  if media_id is null or not coalesce(job.has_images and job.printed_at > now() - interval '10 days'
      and page_no between 1 and least(job.pages, 500) and bytes between 1 and 5000000, false) or not app.may_record(device) then
    raise exception 'invalid';
  end if;
  if exists (select from public.print_pages p where p.entity_id = device.entity_id and p.print_job_id = job.id and p.page_no = device_page_link.page_no) then
    return '{"done": true}';
  end if;
  insert into app.uploads as u (device_id, media_id, kind, file_path, row)
    values (device.id, media_id, 'page', app.new_path(device.entity_id, device.id, job.printed_at, 'webp'),
      jsonb_build_object('print_job_id', job.id, 'page_no', page_no, 'bytes', bytes))
    on conflict on constraint uploads_device_id_media_id_key do update set row = excluded.row where u.done_at is null and u.kind = 'page'
    returning * into known;
  if known.id is null then
    raise exception 'invalid';
  end if;
  return jsonb_build_object('done', false, 'path', known.file_path);
end $function$;

create or replace function public.device_uninstall_code(device_key text, request uuid, code_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  device constant public.devices := app.device_of_key(device_key);
  asked public.uninstall_requests;
  code_tries_left int;
  counted app.hit_answer;
begin
  select * into asked from public.uninstall_requests r where r.entity_id = device.entity_id and r.device_id = device.id and r.id = request;
  if asked.id is null then
    raise exception 'invalid';
  elsif asked.state in ('approved', 'removed') then
    return jsonb_build_object('state', 'approved');
  end if;
  code_tries_left := app.approve_uninstall(asked, device_uninstall_code.code_hash, null);
  if code_tries_left is null then
    return jsonb_build_object('state', 'approved');
  end if;
  counted := app.hit('uninstall ' || device.id, 5, '1 hour', '1 hour');
  update public.uninstall_requests r set tries = r.tries + 1 where r.id = asked.id;
  return case when counted.wait_seconds > 0
    then jsonb_build_object('state', 'too_many', 'wait_seconds', counted.wait_seconds)
    else jsonb_build_object('state', 'refused', 'tries_left', counted.tries_left, 'code_tries_left', code_tries_left) end;
end $function$;

create or replace function public.device_uninstall_done(device_key text, request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  device public.devices;
begin
  -- The seats are held before the device, as everywhere.
  perform app.hold_seats(k.entity_id) from public.device_keys k where k.key_hash = app.fingerprint(device_key);
  device := app.device_of_key(device_key);
  perform app.finish_uninstall(device, request);
  return '{"done": true}';
end $function$;

create or replace function public.device_uninstall_request(device_key text, request uuid, approver_number text, asked_at timestamp with time zone DEFAULT NULL::timestamp with time zone, offline boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  device constant public.devices := app.device_of_key(device_key);
  asked public.uninstall_requests;
  approver public.users;
  counted app.hit_answer;
  approved uuid;
  why text;
  new_state text;
begin
  if request is null or offline is null or coalesce(approver_number, '') !~ '^[0-9]{0,8}$'
    or offline and asked_at is null then
    raise exception 'invalid';
  end if;
  select * into asked from public.uninstall_requests r where r.id = request;
  if asked.device_id <> device.id then
    raise exception 'invalid';
  elsif asked.state in ('approved', 'removed') then
    return jsonb_build_object('state', 'approved');
  end if;

  if offline then
    if asked.id is null then
      if (app.hit('uninstall offline ' || device.id, 100, '1 hour', '1 hour')).wait_seconds > 0 then
        raise exception 'limit_reached';
      end if;
      insert into public.uninstall_requests (id, entity_id, sequence, device_id, asked_at, typed_number, state, reason)
        values (request, device.entity_id, app.next_number(device.entity_id, 'uninstall'), device.id,
          greatest(least(device_uninstall_request.asked_at, now()), now() - interval '10 days'), coalesce(approver_number, ''),
          'refused', 'offline')
        returning * into asked;
      perform app.tell_uninstall(device, asked);
    end if;
    return jsonb_build_object('state', 'refused');
  end if;

  select r.id into approved from public.uninstall_requests r
    where r.entity_id = device.entity_id and r.device_id = device.id and r.state = 'approved';
  if approved is not null then
    return jsonb_build_object('state', 'approved', 'request', approved);
  end if;
  -- The answer got lost on the way, and the program asks the same again.
  if asked.asked_at > now() - interval '1 minute' and asked.typed_number = coalesce(approver_number, '') then
    if (app.hit('uninstall again ' || device.id, 10, '1 hour', '1 hour')).wait_seconds = 0 then
      return jsonb_build_object('state', case when asked.state = 'waiting' then 'code_sent' else 'refused' end, 'tries_left',
        (select greatest(0, 5 - l.hits) from app.limits l where l.key = 'uninstall ' || device.id));
    end if;
  end if;

  counted := app.hit('uninstall ' || device.id, 5, '1 hour', '1 hour');
  if counted.wait_seconds > 0 then
    -- Counted with the last one, so that nobody fills the list. That one was told to the Admins.
    update public.uninstall_requests r set tries = r.tries + 1
      where r.id = (select l.id from public.uninstall_requests l where l.entity_id = device.entity_id and l.device_id = device.id
        order by l.created_at desc, l.sequence desc limit 1);
    perform app.note_uninstall(device, null,
      format('approver User ID %s · too many tries', coalesce(nullif(approver_number, ''), 'left empty')));
    return jsonb_build_object('state', 'too_many', 'wait_seconds', counted.wait_seconds);
  end if;

  select * into approver from public.users u where u.entity_id = device.entity_id and u.user_number = approver_number;
  why := case when approver.id is null then 'unknown' when not app.may_approve_uninstall(approver) then 'no_right' end;
  new_state := case when why is null then 'waiting' else 'refused' end;
  -- One question at a time for each device, and the last one counts.
  update public.uninstall_requests r set state = 'refused', reason = 'replaced'
    where r.entity_id = device.entity_id and r.device_id = device.id and r.state = 'waiting' and r.id <> request;
  update public.sign_in_codes c set used_at = now()
    where c.entity_id = device.entity_id and c.used_at is null and c.uninstall_id in (
      select r.id from public.uninstall_requests r where r.entity_id = device.entity_id and r.device_id = device.id);
  if asked.id is null then
    insert into public.uninstall_requests (id, entity_id, sequence, device_id, typed_number, approver_id, state, reason)
      values (request, device.entity_id, app.next_number(device.entity_id, 'uninstall'), device.id, coalesce(approver_number, ''),
        case when why is null then approver.id end, new_state, why)
      returning * into asked;
  else
    update public.uninstall_requests r set tries = r.tries + 1, asked_at = now(), typed_number = coalesce(approver_number, ''),
        approver_id = case when why is null then approver.id end, state = new_state, reason = why
      where r.id = asked.id returning * into asked;
  end if;
  perform app.tell_uninstall(device, asked);
  return jsonb_build_object('state', case when why is null then 'code_sent' else 'refused' end, 'tries_left', counted.tries_left);
end $function$;

create or replace function public.device_update_link(device_key text, program_version text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  told constant text := app.update_command(app.device_of_key(device_key)) -> 0 ->> 'version';
begin
  if told is null or told is distinct from device_update_link.program_version then
    raise exception 'invalid';
  end if;
  return jsonb_build_object('version', told);
end $function$;

create or replace function public.device_upload_batch(device_key text, batch_id uuid, events jsonb, minutes jsonb DEFAULT '[]'::jsonb, apps jsonb DEFAULT '[]'::jsonb, hardware jsonb DEFAULT NULL::jsonb, notices jsonb DEFAULT '[]'::jsonb, logs jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  device public.devices;
  refused uuid[];
  refused_minutes jsonb := '[]';
begin
  perform app.hold_for_machine(device_key, hardware);
  device := app.device_of_key(device_key);
  if batch_id is null then
    raise exception 'invalid';
  end if;
  perform app.check_list(events, 500, true);
  perform app.check_list(coalesce(minutes, '[]'), 1500, false);
  perform app.check_list(coalesce(apps, '[]'), 1000, true);
  perform app.check_list(coalesce(notices, '[]'), 50, true);
  perform app.check_list(coalesce(nullif(logs -> 'prints', 'null'), '[]'), 500, true);
  -- One batch every 5 minutes is usual. After a week offline about 20 come at once.
  if (app.hit('upload ' || device.id, 120, interval '1 hour', interval '10 minutes')).wait_seconds > 0 then
    raise exception 'limit_reached';
  end if;

  refused := app.save_events(device, events);
  if jsonb_typeof(hardware) = 'object' and app.may_record(device) then
    perform app.save_hardware(device, hardware);
  end if;
  if jsonb_array_length(coalesce(notices, '[]')) > 0 then
    refused := refused || app.save_notices(device, notices);
  end if;
  if jsonb_array_length(coalesce(minutes, '[]')) > 0 then
    refused_minutes := app.save_minutes(device, minutes);
    perform app.drop_spoiled(device, minutes);
    perform app.note_places(device, minutes, logs ->> 'place');
  end if;
  if jsonb_array_length(coalesce(apps, '[]')) > 0 then
    refused := refused || app.save_apps(device, apps);
  end if;
  -- After the minutes, which say when it was Private time.
  if jsonb_typeof(logs -> 'prints') = 'array' then
    refused := refused || app.save_prints(device, logs -> 'prints');
  end if;
  refused := refused || app.save_logs(device, logs) || app.save_said(device, logs) || app.save_fires(device, logs)
    || app.save_steady(device, logs);
  return jsonb_build_object('refused', refused, 'refused_minutes', refused_minutes);
end $function$;

create or replace function public.device_upload_link(device_key text, media_id uuid, kind text, taken_at timestamp with time zone, account text, screen_no integer, bytes integer, thumb_bytes integer, is_blurred boolean, reason text, fire uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  device public.devices := app.device_of_key(device_key);
  known app.uploads;
  who record;
  fired public.rule_fires;
  rule public.rules;
  heard_at timestamptz;
begin
  -- One a minute on four screens for a whole day comes to 5,760. After a week offline a device needs some hours.
  if (app.hit('files ' || device.id, 1500, interval '1 hour', interval '10 minutes')).wait_seconds > 0 then
    raise exception 'limit_reached';
  end if;
  if media_id is null or kind is distinct from 'screenshot' or not coalesce(reason in ('schedule', 'rule', 'on_demand')
      and screen_no between 1 and 16 and bytes between 1 and 10000000 and thumb_bytes between 1 and 200000
      and taken_at <= now() + interval '1 minute' and taken_at > now() - interval '10 days', false)
    or not app.may_record(device) then
    raise exception 'invalid';
  end if;
  select * into who from app.credit(device.id, account, taken_at);
  if who.location_id is null or app.is_private(device.id, device.entity_id, taken_at) then
    raise exception 'invalid';
  end if;
  -- Someone asked for exactly this one, of whoever is on it.
  if reason = 'on_demand' and not exists (select from app.asked_shots a where a.id = device_upload_link.media_id and a.device_id = device.id
      and a.screen_no = device_upload_link.screen_no and a.person_id is not distinct from who.person_id
      and taken_at between a.asked_at - interval '1 minute' and a.asked_at + interval '5 minutes') then
    raise exception 'invalid';
  end if;
  -- One each minute for as long as the rule says. The device hears within 10 minutes of what the site judged.
  if reason = 'rule' then
    fired := app.fire_for(device, fire, who.person_id, taken_at);
    select r.* into rule from public.rules r where r.id = fired.rule_id;
    heard_at := case when fired.for_device then fired.created_at else fired.fired_at end;
    if fired.id is null or not (rule.actions ?| '{shot1,shots}' or rule.changed_at > heard_at)
      or (rule.changed_at <= heard_at and taken_at > case when fired.for_device then fired.created_at + interval '10 minutes' else fired.fired_at end
        + (coalesce((rule.actions ->> 'shots')::int, 1) + 2) * interval '1 minute') then
      raise exception 'invalid';
    end if;
  end if;
  -- The device follows its settings. This is for one that missed a change, and gives it 2 minutes to hear of it.
  device.location_id := who.location_id;
  if (select bool_and(s.shots_off or (s.blur and not coalesce(device_upload_link.is_blurred, false)))
      from unnest(array[taken_at, taken_at - interval '2 minutes']) moment
      cross join lateral app.capture_at(device, who.person_id, moment) s) then
    raise exception 'invalid';
  end if;

  -- What it says the last time is what counts, because that is the file it sends.
  insert into app.uploads as u (device_id, media_id, kind, file_path, thumb_path, row)
    values (device.id, media_id, kind, app.new_path(device.entity_id, device.id, taken_at, 'webp'), app.new_path(device.entity_id, device.id, taken_at, 'webp'),
      jsonb_build_object('person_id', who.person_id, 'location_id', who.location_id, 'area_id', who.area_id,
        'taken_at', taken_at, 'screen_no', screen_no, 'bytes', bytes, 'reason', reason, 'rule_id', rule.id,
        'is_blurred', coalesce(is_blurred, false)))
    on conflict on constraint uploads_device_id_media_id_key do update set row = excluded.row where u.done_at is null
    returning * into known;
  if known.id is null then
    return '{"done": true}';
  end if;
  return jsonb_build_object('done', false, 'path', known.file_path, 'thumb_path', known.thumb_path);
end $function$;

create or replace function public.peripherals_log(show text DEFAULT 'usb'::text, page integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  most constant int := 1000;
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  opens constant boolean := app.can('screen_text.view');
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  elsif show is null or show not in ('usb', 'scans', 'clipboard') then
    raise exception 'invalid';
  end if;
  return case when show = 'usb' or opens then app.log_page(show, page) else '{"found": 0, "more": false, "rows": null}' end
    || jsonb_build_object(
      'clipboard_on', (select e.clipboard_since is not null from public.entities e where e.id = customer),
      'counts', (select jsonb_object_agg(k.kind, case when k.kind = 'usb' or opens
          then (select count(*) from app.logged(array[k.kind], customer, people, places, most)) end)
        from unnest('{usb,scans,clipboard}'::text[]) k (kind)));
end $function$;

create or replace function public.enrolment_code_renew()
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant uuid := app.my_user_id();
  customer constant uuid := app.my_entity_id();
  new_code constant text := encode(extensions.gen_random_bytes(16), 'hex');
  made uuid;
begin
  if not app.can('devices.manage') then
    raise exception 'forbidden';
  end if;
  -- One renewal at a time.
  perform from public.entities e where e.id = customer for no key update;
  update public.enrolment_codes c set cancelled_at = now(), cancelled_by = me
    where c.entity_id = customer and c.cancelled_at is null;
  insert into public.enrolment_codes (entity_id, code_hash, issued_by)
    values (customer, app.fingerprint(new_code), me) returning id into made;
  perform app.write_audit(customer, me, 'Installer code renewed', 'enrolment_code', made, null, null);
  return new_code;
end $function$;

create or replace function public.export_files(job uuid, kind text, after jsonb, most integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '60s'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare
  asked constant public.export_jobs := app.need_export(job);
  customer constant uuid := asked.entity_id;
  nobody constant uuid := '00000000-0000-0000-0000-000000000000';
  in_group constant uuid := coalesce((after ->> 'group')::uuid, nobody);
  since constant timestamptz := coalesce((after ->> 'at')::timestamptz, '-infinity');
  last_id constant uuid := coalesce((after ->> 'id')::uuid, nobody);
  kept constant timestamptz := app.kept_from('screenshot', asked.entity_id);
begin
  if kind = 'screenshots' then
    return (select coalesce(jsonb_agg(jsonb_build_object('path', s.file_path, 'bytes', s.bytes, 'text', s.screen_text,
        'name', format('Screenshots/%s/%s/%s screen %s', to_char(s.taken_at at time zone l.time_zone, 'YYYY-MM-DD'), p.number,
          to_char(s.taken_at at time zone l.time_zone, 'HH24-MI-SS'), s.screen_no),
        'key', jsonb_build_object('group', s.device_id, 'at', s.taken_at, 'id', s.id)) order by s.device_id, s.taken_at, s.id), '[]')
      -- One device at a time: over all of them at once each page would sort everything that is still to come.
      from (select c.* from (select g.id from public.devices g where g.entity_id = customer and g.id >= in_group order by g.id) g
        cross join lateral (select * from public.screenshots o where o.entity_id = customer and o.device_id = g.id
            and (g.id > in_group or (o.taken_at, o.id) > (since, last_id))
            and o.taken_at >= case when g.id = in_group then since else '-infinity' end
            and o.taken_at > kept and o.created_at <= asked.created_at and not app.is_private(o.device_id, customer, o.taken_at)
          order by o.taken_at, o.id limit most) c
        order by g.id, c.taken_at, c.id limit most) s
      join public.devices p on p.id = s.device_id join public.locations l on l.id = s.location_id);
  elsif kind = 'recordings' then
    return (select coalesce(jsonb_agg(jsonb_build_object('path', r.file_path, 'bytes', r.bytes, 'text', r.screen_text, 'name', 'Recordings/' || r.number,
        'key', jsonb_build_object('at', r.asked_at, 'id', r.id)) order by r.asked_at, r.id), '[]')
      from (select * from public.recordings c where c.entity_id = customer and (c.asked_at, c.id) > (since, last_id) and c.file_path is not null
          and c.state = 'saved' and c.asked_at > app.kept_from('recording', customer) and c.created_at <= asked.created_at
        order by c.asked_at, c.id limit most) r);
  elsif kind = 'pages' then
    return (select coalesce(jsonb_agg(jsonb_build_object('path', g.file_path, 'bytes', g.bytes,
        'name', format('Printed pages/%s/%s/%s page %s', to_char(g.printed_at at time zone l.time_zone, 'YYYY-MM-DD'), p.number,
          to_char(g.printed_at at time zone l.time_zone, 'HH24-MI-SS'), g.page_no),
        'key', jsonb_build_object('at', g.printed_at, 'id', g.id, 'page', g.page_no)) order by g.printed_at, g.id, g.page_no), '[]')
      from (select j.id, j.printed_at, j.device_id, j.location_id, c.page_no, c.file_path, c.bytes
          from public.print_jobs j join public.print_pages c on c.entity_id = j.entity_id and c.print_job_id = j.id
          where j.entity_id = customer and (j.printed_at, j.id, c.page_no) > (since, last_id, coalesce((after ->> 'page')::int, 0))
            and j.printed_at > app.kept_from('page', customer) and c.created_at <= asked.created_at
          order by j.printed_at, j.id, c.page_no limit most) g
      join public.devices p on p.id = g.device_id join public.locations l on l.id = g.location_id);
  elsif kind = 'attachments' then
    return (select coalesce(jsonb_agg(jsonb_build_object('path', f.path, 'bytes', f.bytes, 'name', format('Work data/Files/%s/', t.code), 'file', f.name,
        'nth', (select count(*) from public.task_files o where o.task_id = f.task_id and lower(o.name) = lower(f.name) and o.ready_at is not null
          and (o.created_at, o.id) < (f.created_at, f.id)),
        'key', jsonb_build_object('at', f.created_at, 'id', f.id)) order by f.created_at, f.id), '[]')
      from (select * from public.task_files c where c.entity_id = customer and (c.created_at, c.id) > (since, last_id) and c.ready_at is not null
          and c.created_at <= asked.created_at order by c.created_at, c.id limit most) f
      join public.tasks t on t.id = f.task_id);
  end if;
  raise exception 'invalid: kind';
end $function$;

create or replace function public.insights_page(page integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare
  me constant public.users := app.need_right('monitoring.view');
  mine constant uuid[] := app.my_person_ids();
  allows constant boolean := app.can('rules.manage');
begin
  return (
    with noticed as materialized (
      select f.*, case when f.kind in ('steady_input', 'other_user') then f.kind else 'other' end as panel,
        row_number() over (partition by f.kind, f.person_id, f.mark order by f.day desc) as again,
        count(*) over (partition by f.kind, f.person_id, f.mark) as days
      from app.my_flags(me) f where not app.is_allowed_input(f)
    ),
    -- The same thing on several days is one line.
    flags as materialized (
      select n.*, row_number() over (partition by n.panel order by n.day desc, n.started_at desc, n.id) as place from noticed n where n.again = 1
    ),
    people as materialized (
      select u.id, app.full_name(u) as name, u.user_number, u.title, coalesce(r.score, 0) as score, coalesce(r.reasons, '{}') as reasons,
        row_number() over (order by coalesce(r.score, 0) desc, lower(app.full_name(u)), u.user_number) as place
      from public.users u left join public.risk_scores r on r.entity_id = u.entity_id and r.person_id = u.id
      where u.entity_id = me.entity_id and u.id = any (mine) and u.id <> me.id and u.is_monitored and u.status <> 'deactivated'
    )
    select jsonb_build_object('may_allow', allows, 'totals', (select jsonb_object_agg(k.panel, (select count(*) from flags f where f.panel = k.panel))
        from unnest('{steady_input,other_user,other}'::text[]) k (panel)), 'found', (select count(*) from people),
      'flags', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'day', f.day, 'days', f.days, 'at', f.started_at, 'who', app.full_name(u),
          'number', u.user_number, 'device', p.number, 'app', f.app, 'detail', f.detail,
          'zone', coalesce(app.zone_of(f.person_id, f.device_id), 'Asia/Kolkata')) order by f.day desc, f.started_at desc, f.id), '[]')
        from flags f join public.users u on u.id = f.person_id left join public.devices p on p.id = f.device_id where f.place <= 20),
      'people', (select coalesce(jsonb_agg(jsonb_build_object('number', e.user_number, 'name', e.name, 'title', e.title, 'score', e.score,
          'reasons', e.reasons) order by e.place), '[]') from people e
        where e.place > (greatest(page, 1)::bigint - 1) * 50 and e.place <= greatest(page, 1)::bigint * 50),
      'allowed', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name) order by lower(a.name)), '[]')
        from public.allowed_input_apps a where allows and a.entity_id = me.entity_id)));
end $function$;

create or replace function public.live_look(sessions uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant public.users := app.need_right('live.start');
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  live public.live_view_sessions;
  link app.live_links;
  watched public.devices;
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
      select * into watched from public.devices p where p.id = live.device_id;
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
        where r.entity_id = me.entity_id and r.device_id = live.device_id and r.state = 'asked' and r.stopped_at is null
          and coalesce(app.ends_at(r) > now(), r.asked_at > now() - interval '3 minutes') order by r.asked_at desc limit 1),
      'shotsWaiting', (select count(*) from app.asked_shots a where a.session_id = live.id and a.done_at is null
        and a.asked_at > now() - interval '3 minutes'),
      'shotsLost', (select count(*) from app.asked_shots a where a.session_id = live.id and a.done_at is null
        and a.asked_at <= now() - interval '3 minutes'));
  end loop;
  return answers;
end $function$;

create or replace function public.live_show(session uuid, screen_no integer, video boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  live constant public.live_view_sessions := app.my_live(session);
begin
  if live.kind <> 'video' or not coalesce(live_show.screen_no between case when video then 1 else 0 end and 16, false) then
    raise exception 'invalid';
  elsif not video and (app.capture_for((select p from public.devices p where p.id = live.device_id), live.person_id)).shots_off then
    raise exception 'invalid' using detail = 'off';
  end if;
  update app.live_links l set screen_no = live_show.screen_no, is_video = video where l.session_id = live.id;
end $function$;

create function public.live_start(devices uuid[], wall boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant public.users := app.need_right('live.start');
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  company constant public.entities := (select e from public.entities e where e.id = me.entity_id);
  watched public.devices;
  who record;
  live public.live_view_sessions;
  problem text;
  started jsonb := '[]';
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  elsif not coalesce(cardinality(devices) between 1 and case when wall then 4 else 1 end, false) then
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
    select p.* from unnest(devices) with ordinality as asked (id, place)
      join public.devices p on p.entity_id = me.entity_id and p.id = asked.id order by asked.place
  loop
    -- Who is at the device now decides who may watch it.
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
    insert into public.live_view_sessions (entity_id, device_id, person_id, location_id, area_id, viewer_id, kind, sound)
      values (me.entity_id, watched.id, who.person_id, who.location_id, who.area_id, me.id,
        case when wall then 'wall' else 'video' end,
        -- On an employee's own device the sound could be of a private account.
        not wall and company.live_sound and watched.ownership = 'company')
      returning * into live;
    insert into app.live_links (session_id, is_video) values (live.id, not wall);
    perform app.write_audit(me.entity_id, me.id, 'Live view', 'device', watched.id, null, null,
      format('%s %s', case when wall then 'Watching screenshots of' else 'Started watching' end, watched.number));
    started := started || jsonb_build_object('id', live.id, 'deviceId', watched.id, 'sound', live.sound, 'screens', app.screens_of(watched));
  end loop;
  if started = '[]' then
    raise exception '%', case when wall then 'offline' else 'not_found' end;
  end if;
  return started;
end $function$;
revoke all on function public.live_start(uuid[], boolean) from public, anon, authenticated, service_role;
grant execute on function public.live_start(uuid[], boolean) to authenticated;

create or replace function public.live_wall(place uuid DEFAULT NULL::uuid, page integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant public.users := app.need_right('live.start');
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  my_devices constant uuid[] := app.my_device_ids();
  may_shots constant boolean := app.can('screenshots.view');
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  end if;
  return (
    with mine as materialized (
      select p.id, p.location_id, p.sequence, coalesce(p.last_seen_at > now() - interval '2 minutes', false) as is_on
      from public.devices p where p.entity_id = me.entity_id and p.id = any (my_devices) and p.seat_state = 'ok'),
    found as (select m.* from mine m where place is null or m.location_id = place),
    shown as (
      select f.*, p as device, c.person_id as person_now, c.location_id is not null and p.signed_in_account_id is not null
          and case when c.person_id is null then c.area_id = any (places) else c.person_id = any (people) end as may_watch
      from (select * from found f order by f.is_on desc, f.sequence limit 48 offset (greatest(1, least(page, 100000)) - 1) * 48) f
      join public.devices p on p.id = f.id
      left join lateral app.credit(p.id, app.account_in(p), now()) c on true)
    select jsonb_build_object(
      'open', (select count(*) from public.live_view_sessions s join app.live_links l on l.session_id = s.id
        where s.entity_id = me.entity_id and s.kind = 'video' and app.is_open(s, l)),
      'places', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name) order by lower(l.name)), '[]')
        from public.locations l where l.entity_id = me.entity_id and l.id in (select m.location_id from mine m)),
      'mayOpenShots', may_shots,
      'all', (select count(*) from mine), 'found', (select count(*) from found),
      'devices', (select coalesce(jsonb_agg(app.device_card(s.device, people) || jsonb_build_object(
          'screens', app.screens_of(s.device),
          'who', (select trim(u.first_name || ' ' || coalesce(u.last_name, '')) from public.users u
            where u.id = coalesce((s.device).person_id, s.person_now) and u.id = any (people)),
          'mayWatch', coalesce(s.may_watch, false),
          'notMonitored', exists (select from public.users u where not u.is_monitored and u.id = any (people)
            and u.id = case when (s.device).device_use = 'personal' then (s.device).person_id else
              (select x.person_id from public.device_accounts x where x.id = (s.device).signed_in_account_id) end),
          'shotsOff', (app.capture_for(s.device, s.person_now)).shots_off,
          'shot', (select jsonb_build_object('at', c.taken_at, 'thumb_path', c.thumb_path, 'blurred', c.is_blurred,
              'app', (select jsonb_build_object('name', coalesce(u.site_host, u.app_name), 'title', u.window_title)
                from public.app_usage u where u.entity_id = c.entity_id and u.device_id = c.device_id and u.started_at <= c.taken_at
                  and u.started_at > c.taken_at - interval '1 hour' and u.ended_at > c.taken_at
                  and u.person_id is not distinct from c.person_id order by u.started_at desc limit 1))
            from public.screenshots c where may_shots and c.entity_id = me.entity_id and c.device_id = s.id
              and c.taken_at > app.kept_from('screenshot') and not app.is_private(c.device_id, c.entity_id, c.taken_at)
              and case when c.person_id is null then c.area_id = any (places) else c.person_id = any (people) end
            order by c.taken_at desc, c.screen_no limit 1)) order by s.is_on desc, s.sequence), '[]')
        from shown s)));
end $function$;

create or replace function public.location_deactivate(location_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant public.users := app.need_right('masters.manage');
  place public.locations;
  devices int;
  people int;
begin
  select l.* into place from public.locations l
    where l.id = location_deactivate.location_id and l.entity_id = me.entity_id and l.is_active for update;
  if place.id is null then
    raise exception 'not_found';
  end if;
  devices := (select count(*) from public.devices p where p.entity_id = me.entity_id and p.location_id = place.id);
  people := (select count(*) from public.users u
    where u.entity_id = me.entity_id and u.home_location_id = place.id and u.status <> 'deactivated');
  if devices + people > 0 then
    return jsonb_build_object('devices', devices, 'people', people);
  end if;
  update public.locations l set is_active = false where l.id = place.id;
  update public.areas a set is_active = false where a.entity_id = me.entity_id and a.location_id = place.id;
  perform app.write_audit(me.entity_id, me.id, 'Location deleted', 'location', place.id, app.location_details(place), null,
    place.name);
  return null;
end $function$;

create or replace function public.media_export(id uuid, who text, on_day date, hour integer, recordings boolean, format text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant public.users := app.need_right('media.export');
  person public.users;
  device public.devices;
  hours tstzrange;
  asked jsonb;
  shots int;
  clips int;
begin
  if not (app.can('monitoring.view') and app.can('screenshots.view') and (recordings is false or app.can('recordings.view'))) then
    raise exception 'forbidden';
  end if;
  perform app.need(media_export.id is not null, 'id');
  perform app.need(on_day is not null, 'on_day');
  perform app.need(coalesce(hour between 0 and 23, true), 'hour');
  perform app.need(coalesce(format in ('zip', 'pdf'), false), 'format');
  select u.* into person from public.users u where u.entity_id = me.entity_id and u.user_number = who and u.id = any (app.my_person_ids());
  if person.id is null then
    select p.* into device from public.devices p where p.entity_id = me.entity_id and p.number = who;
    if device.id is null then
      raise exception 'not_found';
    end if;
  end if;
  hours := app.hours_of(person.id, device.id, on_day);
  asked := jsonb_build_object('person', person.id, 'device', device.id, 'places', case when device.id is not null then to_jsonb(app.my_scope_area_ids()) end,
    'from_at', lower(hours), 'to_at', upper(hours), 'day', on_day, 'hour', hour, 'clips', recordings,
    'zone', coalesce(app.zone_of(person.id, device.id), 'Asia/Kolkata'), 'name', coalesce(app.full_name(person), device.number || ' · ' || device.windows_name));
  perform pg_advisory_xact_lock(hashtextextended('export ' || me.id, 0));
  if exists (select from public.export_jobs j where j.id = media_export.id) then
    return;
  elsif (select count(*) from public.export_jobs j where j.entity_id = me.entity_id and j.asked_by = me.id and j.kind = 'media' and j.state = 'waiting') >= 3 then
    raise exception 'too_many';
  end if;
  shots := (select count(*) from app.media_shots(me.entity_id, asked));
  clips := (select count(*) from app.media_clips(me.entity_id, asked));
  if shots + clips = 0 then
    raise exception 'nothing';
  end if;
  insert into public.export_jobs (id, entity_id, asked_by, kind, report, format, row_count, filters)
    values (media_export.id, me.entity_id, me.id, 'media', 'screenshots', case when recordings then 'zip' else media_export.format end, shots,
      asked || jsonb_build_object('sheet', media_export.format = 'pdf'));
  perform app.write_audit(me.entity_id, me.id, 'Media export', case when device.id is null then 'user' else 'device' end, coalesce(person.id, device.id), null, null,
    format('Exported %s screenshot%s%s of %s (%s%s) as a %s', shots, case when shots <> 1 then 's' end,
      case when recordings then format(' and %s recording%s', clips, case when clips <> 1 then 's' end) end, asked ->> 'name', to_char(on_day, 'FMDD Mon YYYY'),
      case when hour is not null then format(', %s:00–%s:00', lpad(hour::text, 2, '0'), lpad((hour + 1)::text, 2, '0')) end,
      case media_export.format when 'pdf' then 'PDF contact sheet' else 'zip of images' end));
end $function$;

create or replace function public.media_files(job uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '60s'
AS $function$
declare
  asked public.export_jobs;
  zone text;
begin
  select j.* into asked from public.export_jobs j where j.id = job and j.kind = 'media' and j.state = 'waiting' and j.busy_until > now();
  if asked.id is null then
    raise exception 'not_found';
  end if;
  zone := asked.filters ->> 'zone';
  return jsonb_build_object('name', asked.filters -> 'name', 'day', asked.filters -> 'day', 'hour', asked.filters -> 'hour', 'sheet', asked.filters -> 'sheet',
    'shots', (select coalesce(jsonb_agg(jsonb_build_object('key', s.id, 'path', s.file_path, 'small', s.thumb_path, 'bytes', s.bytes, 'device', p.number, 'screen', s.screen_no,
        'time', to_char(s.taken_at at time zone zone, 'HH24:MI'), 'name', format('Screenshots/%s/%s/%s screen %s', to_char(s.taken_at at time zone zone, 'YYYY-MM-DD'),
          p.number, to_char(s.taken_at at time zone zone, 'HH24-MI-SS'), s.screen_no)) order by s.taken_at, p.number, s.screen_no), '[]')
      from app.media_shots(asked.entity_id, asked.filters) s join public.devices p on p.id = s.device_id),
    'clips', (select coalesce(jsonb_agg(jsonb_build_object('key', r.id, 'path', r.file_path, 'bytes', r.bytes, 'name', 'Recordings/' || r.number) order by r.asked_at, r.sequence), '[]')
      from app.media_clips(asked.entity_id, asked.filters) r));
end $function$;

create or replace function public.media_link(kind text, ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
begin
  if kind is distinct from 'screenshot' then
    raise exception 'invalid';
  elsif not (app.can('monitoring.view') and app.can('screenshots.view')) then
    raise exception 'forbidden';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'path', s.file_path)), '[]')
    from public.screenshots s
    where s.entity_id = customer and s.id = any (ids[1:500]) and s.taken_at > (select app.kept_from('screenshot'))
      and case when s.person_id is null then s.area_id = any (places) else s.person_id = any (people) end
      and not app.is_private(s.device_id, customer, s.taken_at));
end $function$;

create or replace function public.my_private_time()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant uuid := app.my_user_id();
begin
  if me is null then
    raise exception 'forbidden';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('device', n.device, 'since', n.since) order by n.since), '[]')
    from app.private_now(me) n);
end $function$;

create function public.network_log(page integer DEFAULT 1, show text DEFAULT 'all'::text, from_day date DEFAULT NULL::date, to_day date DEFAULT NULL::date, device_number text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare
  most constant int := 10000;
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  kinds constant text[] := case show when 'wifi' then '{wifi}' when 'cable' then '{cable}' when 'drop' then '{drop}'
    else '{wifi,cable,drop}' end;
  kept_from constant timestamptz := app.kept_from('log');
  one constant uuid := (select p.id from public.devices p where p.entity_id = customer and p.number = device_number);
  -- A day begins at another moment in each place, and nowhere more than a day apart.
  ends_after constant timestamptz := case when show = 'now' then now() else coalesce(from_day::timestamp at time zone 'UTC' - interval '1 day', '-infinity') end;
  starts_before constant timestamptz := coalesce(to_day::timestamp at time zone 'UTC' + interval '2 days', 'infinity');
  ids uuid[];
  found int;
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  end if;
  if show is null or show not in ('all', 'now', 'wifi', 'cable', 'drop') then
    raise exception 'invalid';
  end if;
  with recent as materialized (
      select r.* from (
        (select n.* from public.network_events n where n.entity_id = customer and n.person_id = any (people) and n.kind = any (kinds)
          and n.started_at > kept_from and n.started_at < starts_before and coalesce(n.ended_at, 'infinity') > ends_after
          and (device_number is null or n.device_id = one) order by n.started_at desc, n.id limit most + 1)
        union all
        (select n.* from public.network_events n where n.entity_id = customer and n.person_id is null and n.area_id = any (places)
          and n.kind = any (kinds) and n.started_at > kept_from and n.started_at < starts_before
          and coalesce(n.ended_at, 'infinity') > ends_after
          and (device_number is null or n.device_id = one) order by n.started_at desc, n.id limit most + 1)) r),
    placed as materialized (
      select r.id, r.started_at from recent r join public.devices p on p.id = r.device_id join public.locations l on l.id = r.location_id
      -- Only where the answer depends on it: it is looked up for each.
      cross join lateral (select case when show = 'now' or (from_day is not null and r.ended_at is null)
        then app.connection_state(r, p.last_seen_at, p.removed_at) end as state) s
      where (show <> 'now' or s.state = 'on')
        and (to_day is null or r.started_at < (to_day + 1)::timestamp at time zone l.time_zone)
        and (from_day is null or from_day::timestamp at time zone l.time_zone < case when r.ended_at is not null then r.ended_at
          when s.state = 'on' then now() when s.state = 'offline' then greatest(r.started_at, p.last_seen_at)
          else (select min(e.started_at) from public.network_events e where e.entity_id = customer and e.device_id = r.device_id
            and e.kind = r.kind and e.started_at > r.started_at) end
          or r.started_at >= from_day::timestamp at time zone l.time_zone)
      order by r.started_at desc, r.id limit most + 1)
    select count(*), array(select o.id from placed o order by o.started_at desc, o.id
        offset (greatest(page, 1)::bigint - 1) * 50 limit least(50, greatest(0, most - (greatest(page, 1)::bigint - 1) * 50)))
      into found, ids from placed;
  return jsonb_build_object('found', least(found, most), 'more', found > most,
    'rows', (select coalesce(jsonb_agg(c.facts order by array_position(ids, c.id)), '[]') from app.connections(customer, ids) c),
    'today', (
      with recent as materialized (
          select n.* from public.network_events n where n.entity_id = customer and coalesce(n.ended_at, 'infinity') > now() - interval '1 day'
            and case when n.person_id is null then n.area_id = any (places) else n.person_id = any (people) end
            and (device_number is null or n.device_id = one)),
        standing as materialized (
          select r.*, date_trunc('day', now(), l.time_zone) as midnight, app.connection_state(r, p.last_seen_at, p.removed_at) as state
          from recent r join public.devices p on p.id = r.device_id join public.locations l on l.id = r.location_id),
        devices_on as (select s.device_id, bool_or(s.kind = 'cable') as by_cable from standing s where s.state = 'on' and s.kind <> 'drop' group by 1)
      select jsonb_build_object(
        'cable', (select count(*) from devices_on o where o.by_cable), 'wifi', (select count(*) from devices_on o where not o.by_cable),
        'drops', count(*) filter (where s.kind = 'drop'), 'drop_devices', count(distinct s.device_id) filter (where s.kind = 'drop'),
        'drop_seconds', coalesce(sum(extract(epoch from s.ended_at - greatest(s.started_at, s.midnight))) filter (where s.kind = 'drop'), 0)::int,
        'networks', count(distinct s.name) filter (where s.kind <> 'drop'))
      from standing s where s.state = 'on' or s.ended_at > s.midnight or s.started_at >= s.midnight));
end $function$;
revoke all on function public.network_log(integer, text, date, date, text) from public, anon, authenticated, service_role;
grant execute on function public.network_log(integer, text, date, date, text) to authenticated;

create or replace function public.device_account_match(account_id uuid, person_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  device public.devices := app.device_to_manage((select a.device_id from public.device_accounts a where a.id = account_id));
  account public.device_accounts;
  person public.users;
begin
  select * into account from public.device_accounts a where a.id = account_id and a.device_id = device.id for update;
  if account.id is null then
    raise exception 'not_found';
  end if;
  if device.device_use is distinct from 'multi_user' then
    raise exception 'invalid';
  end if;
  if person_id is not null then
    person := app.person_to_assign(person_id);
    if exists (select from public.device_accounts a where a.device_id = device.id and a.person_id = person.id and a.id <> account.id) then
      raise exception 'duplicate';
    end if;
  end if;
  if account.person_id is distinct from person.id then
    update public.device_accounts a set person_id = person.id where a.id = account.id;
    perform app.write_audit(device.entity_id, app.my_user_id(), 'Windows account matched', 'device', device.id,
      jsonb_build_object('person_id', account.person_id), jsonb_build_object('person_id', person.id),
      device.number || ' · ' || account.name);
  end if;
  return jsonb_build_object('warning', case when not person.is_monitored then 'not_monitored' end);
end $function$;

create function public.device_assign(device_id uuid, device_use text, ownership text, person_id uuid, area_id uuid, work_accounts text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  device public.devices := app.device_to_manage(device_id);
  was constant jsonb := app.device_set_up(device);
  person public.users;
  place public.areas;
  names text[] := '{}';
begin
  if device_use is null or device_use not in ('personal', 'multi_user', 'shared') then
    raise exception 'invalid' using detail = 'device_use';
  end if;
  if ownership is null or ownership not in ('company', 'employee') then
    raise exception 'invalid' using detail = 'ownership';
  end if;
  if device_use = 'personal' then
    if person_id is null then
      raise exception 'invalid' using detail = 'person';
    end if;
    person := app.person_to_assign(person_id);
    select * into place from public.areas a where a.entity_id = device.entity_id and a.id = person.area_id;
  else
    select a.* into place from public.areas a
      join public.locations l on l.entity_id = a.entity_id and l.id = a.location_id and l.is_active
      where a.entity_id = device.entity_id and a.id = device_assign.area_id and a.is_active;
    if place.id is null then
      raise exception 'invalid' using detail = 'area';
    end if;
  end if;
  if ownership = 'employee' then
    select coalesce(array_agg(distinct lower(trim(typed))), '{}') into names
      from unnest(work_accounts) typed where app.account_name(typed) <> '';
    -- "home\work" and "work" typed together are one account.
    names := array(select n from unnest(names) n where n like '%\\%'
      or not exists (select from unnest(names) longer where longer like '%\\%' and app.account_name(longer) = n));
    if cardinality(names) not between 1 and 20 or exists (select from unnest(names) n where char_length(n) > 120)
      -- Two accounts can have the same short name. Only the Admin knows which one is for work.
      or exists (select from unnest(names) n
        where (select count(*) from public.device_accounts a where a.device_id = device.id and app.is_account(a.name, n)) > 1)
    then
      raise exception 'invalid' using detail = 'work_accounts';
    end if;
  end if;

  update public.devices p set device_use = device_assign.device_use, ownership = device_assign.ownership, person_id = person.id,
      location_id = place.location_id, area_id = place.id, seat_state = app.seat_for(device)
    where p.id = device.id returning * into device;
  if ownership = 'employee' then
    -- Every other account on this device is private. It is forgotten, name and all.
    delete from public.device_accounts a where a.device_id = device.id
      and not exists (select from unnest(names) n where app.is_account(a.name, n));
    insert into public.device_accounts (entity_id, device_id, name)
      select device.entity_id, device.id, n from unnest(names) n
      where not exists (select from public.device_accounts a where a.device_id = device.id and app.is_account(a.name, n));
    -- That a notice was read stays on record, without the name of a private account.
    update public.notice_confirmations c set account_name = 'Private account' where c.device_id = device.id
      and not exists (select from unnest(names) n where app.is_account(c.account_name, n));
    -- Nor does a failed sign-in keep one.
    update public.failed_signins f set account_name = null where f.entity_id = device.entity_id and f.device_id = device.id
      and not exists (select from unnest(names) n where app.is_account(f.account_name, n));
    -- So is its hardware, except the Windows version (01-prd.md section 5).
    delete from public.device_hardware h where h.device_id = device.id
      and h.id <> (select n.id from public.device_hardware n where n.device_id = device.id order by n.seen_from desc, n.id limit 1);
    update public.device_hardware h set make = null, model = null, processor = null, memory_mb = null, disks = null,
      graphics = null, displays = null where h.device_id = device.id;
  else
    delete from public.device_accounts a where a.device_id = device.id and a.fingerprint is null and a.person_id is null;
  end if;
  update public.device_accounts a set is_work_account = (device.ownership = 'employee'),
      person_id = case when device.device_use = 'multi_user' then a.person_id end
    where a.device_id = device.id
      and (a.is_work_account <> (device.ownership = 'employee') or (a.person_id is not null and device.device_use <> 'multi_user'));

  if was is distinct from app.device_set_up(device) then
    perform app.write_audit(device.entity_id, app.my_user_id(), 'Device set up', 'device', device.id, was, app.device_set_up(device), device.number);
  end if;
  return jsonb_build_object('warning', case when not person.is_monitored then 'not_monitored' end);
end $function$;
revoke all on function public.device_assign(uuid, text, text, uuid, uuid, text[]) from public, anon, authenticated, service_role;
grant execute on function public.device_assign(uuid, text, text, uuid, uuid, text[]) to authenticated;

create or replace function public.device_choices()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
begin
  if not app.can('devices.manage') then
    raise exception 'forbidden';
  end if;
  return jsonb_build_object(
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'number', u.user_number,
          'name', trim(u.first_name || ' ' || coalesce(u.last_name, '')), 'monitored', u.is_monitored,
          'mode', app.mode_of(u.id))
        order by lower(u.first_name), lower(u.last_name), u.user_number), '[]')
      from public.users u where u.entity_id = customer and u.id = any (people) and u.status <> 'deactivated'),
    'areas', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', l.name || ' › ' || a.name)
        order by lower(l.name), l.id, lower(a.name)), '[]')
      from public.areas a join public.locations l on l.id = a.location_id
      where a.entity_id = customer and a.is_active and l.is_active));
end $function$;

create function public.device_history(device_number text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare
  most constant int := 50;
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  mine constant uuid[] := app.my_device_ids();
  device public.devices;
  same uuid[];
begin
  if not (app.can('monitoring.view') and app.can('devices.view')) then
    raise exception 'forbidden';
  end if;
  select * into device from public.devices p where p.entity_id = customer and p.number = device_number and p.id = any (mine);
  if device.id is null then
    return null;
  end if;
  -- Also those that the reader doesn't see any more, as a device that was removed stands nowhere. Only people whom they see are named.
  same := array(select p.id from public.devices p where p.entity_id = customer and (p.id = device.id or p.machine_id = device.machine_id));
  return (
    with had as (
      select w.id, w.device_id, w.account_id, w.person_id, w.starts_at, w.ends_at,
        lag(w.ends_at) over (partition by w.device_id, w.account_id, w.person_id, w.device_use = 'shared' order by w.starts_at) as before
      from public.device_assignments w
      where w.entity_id = customer and w.device_id = any (same) and case when w.person_id is not null then w.person_id = any (people)
        else w.device_use = 'shared' and w.area_id = any (places) end),
    -- Another Area or owner makes no new line: only another person does, or a time without them.
    grouped as (
      select h.*, count(*) filter (where h.before is distinct from h.starts_at)
        over (partition by h.device_id, h.account_id, h.person_id order by h.starts_at) as spell from had h),
    spells as materialized (
      select g.device_id, g.account_id, g.person_id, min(g.starts_at) as since, nullif(max(coalesce(g.ends_at, 'infinity')), 'infinity') as until,
        row_number() over (order by min(g.starts_at) desc, g.device_id, g.account_id) as place
      from grouped g group by g.device_id, g.account_id, g.person_id, g.spell)
    select jsonb_build_object(
      'joins', (select jsonb_agg(jsonb_build_object('device', p.number, 'name', p.windows_name, 'joined_at', p.created_at,
          'removed_at', p.removed_at, 'last_seen_at', p.last_seen_at) order by p.sequence desc)
        from public.devices p where p.id = any (same) and p.id = any (mine)),
      'since', (select least(min(p.created_at), (select min(s.since) from spells s)) from public.devices p where p.id = any (same)),
      'counted_from', (select min(m.minute_at) from unnest(same) o (id) cross join lateral (
        select m.minute_at from public.activity_minutes m where m.entity_id = customer and m.device_id = o.id
        order by m.minute_at limit 1) m),
      'more', (select count(*) from spells) > most,
      'people', (select coalesce(jsonb_agg(jsonb_build_object('id', s.place, 'device', case when p.id = any (mine) then p.number end,
            'kind', case when s.account_id is not null then 'account' when s.person_id is not null then 'person' else 'shared' end,
            'account', a.name, 'person', app.full_name(u), 'number', case when u.is_monitored then u.user_number end,
            'from', s.since, 'to', s.until, 'active', m.active, 'last', m.last_at) order by s.place), '[]')
        from spells s join public.devices p on p.id = s.device_id left join public.users u on u.id = s.person_id
        left join public.device_accounts a on a.id = s.account_id
        cross join lateral (select count(*) as active, max(m.minute_at) as last_at from public.activity_minutes m
          where m.entity_id = customer and m.device_id = s.device_id and m.minute_at >= s.since and m.minute_at < coalesce(s.until, 'infinity')
            and m.person_id is not distinct from s.person_id and m.state = 'active') m
        where s.place <= most)));
end $function$;
revoke all on function public.device_history(text) from public, anon, authenticated, service_role;
grant execute on function public.device_history(text) to authenticated;

create function public.device_is_same(device_id uuid, is_same boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  device constant public.devices := app.device_to_manage(device_id);
begin
  if is_same is null then
    raise exception 'invalid';
  end if;
  -- Someone else answered, or the earlier device is in contact again.
  if device.maybe_machine_id is null or is_same and app.maybe_number(device) is null then
    raise exception 'not_found';
  end if;
  if is_same then
    perform app.is_machine(device, device.maybe_machine_id, app.my_user_id());
  else
    update public.devices p set maybe_machine_id = null, not_machine_id = p.maybe_machine_id where p.id = device.id;
    perform app.write_audit(device.entity_id, app.my_user_id(), 'Device is another one', 'device', device.id, null, null, device.number);
  end if;
end $function$;
revoke all on function public.device_is_same(uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.device_is_same(uuid, boolean) to authenticated;

create function public.device_key_cancel(device_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant uuid := app.my_user_id();
  mine constant uuid[] := app.my_device_ids();
  device public.devices;
begin
  if not app.can('devices.manage') then
    raise exception 'forbidden';
  end if;
  -- The seats are held before the device, as everywhere.
  perform app.hold_seats(app.my_entity_id());
  select * into device from public.devices p
    where p.id = device_key_cancel.device_id and p.entity_id = app.my_entity_id() and p.id = any (mine)
    -- Held, so a device that is joining again at this moment can't come away with a new key.
    for update;
  if device.id is null then
    raise exception 'not_found';
  end if;
  update public.device_keys k set cancelled_at = now(), cancelled_by = me
    where k.device_id = device.id and k.cancelled_at is null;
  if device.removed_at is null then
    -- It will never hear that a removal was approved, so nobody may think that one ran.
    update public.uninstall_requests r set state = 'refused', reason = 'key_cancelled', approved_at = null
      where r.entity_id = device.entity_id and r.device_id = device.id and r.state in ('waiting', 'approved');
    perform app.retire_device(device);
    perform app.write_audit(device.entity_id, me, 'Device key cancelled', 'device', device.id, null, null, device.number);
  end if;
end $function$;
revoke all on function public.device_key_cancel(uuid) from public, anon, authenticated, service_role;
grant execute on function public.device_key_cancel(uuid) to authenticated;

create function public.device_logs(device_number text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  mine constant uuid[] := app.my_device_ids();
  device uuid;
  ids uuid[];
begin
  if not (app.can('monitoring.view') and app.can('devices.view')) then
    raise exception 'forbidden';
  end if;
  select p.id into device from public.devices p where p.entity_id = customer and p.number = device_number and p.id = any (mine);
  if device is null then
    return null;
  end if;
  ids := array(select e.id from public.network_events e where e.entity_id = customer and e.device_id = device and e.started_at > app.kept_from('log')
      and case when e.person_id is null then e.area_id = any (places) else e.person_id = any (people) end
    order by e.started_at desc, e.id limit 10);
  return jsonb_build_object(
    'network', (select coalesce(jsonb_agg(c.facts order by array_position(ids, c.id)), '[]') from app.connections(customer, ids) c),
    'recent', (select coalesce(jsonb_agg(l.facts || jsonb_build_object('kind', l.kind, 'id', l.id, 'at', l.at) order by l.at desc, l.id), '[]')
      from (select * from app.logged('{usb,print,sign_ins}', customer, people, places, 10, device) n order by n.at desc, n.id limit 10) l));
end $function$;
revoke all on function public.device_logs(text) from public, anon, authenticated, service_role;
grant execute on function public.device_logs(text) to authenticated;

create function public.device_page(device_number text, today timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  mine constant uuid[] := app.my_device_ids();
  people constant uuid[] := app.my_person_ids();
  device public.devices;
begin
  if not (app.can('monitoring.view') and app.can('devices.view')) then
    raise exception 'forbidden';
  end if;
  select * into device from public.devices p
    where p.entity_id = app.my_entity_id() and p.number = device_number and p.id = any (mine);
  if device.id is null then
    return null;
  end if;
  return app.device_card(device, people) || jsonb_build_object(
    'deviceNumber', (select d.number from app.machines d where d.id = device.machine_id), 'joinedAt', device.created_at, 'removedAt', device.removed_at,
    'keyCancelled', device.removed_at is not null and not exists (select from public.uninstall_requests r
      where r.entity_id = device.entity_id and r.device_id = device.id and r.state = 'removed')
      and exists (select from public.device_keys k where k.device_id = device.id and k.cancelled_by is not null),
    -- It joined again, so it goes on under another number, if the reader sees that.
    'isNow', case when device.removed_at is not null then (select o.number from public.devices o where o.entity_id = device.entity_id
      and o.machine_id = device.machine_id and o.sequence > device.sequence and o.id = any (mine) order by o.sequence desc limit 1) end,
    'installedAgain', device.removed_at is not null and exists (select from public.device_keys k where k.device_id = device.id
      and k.cancelled_at is null),
    'maybe', case when device.maybe_machine_id is not null and app.can('devices.manage') then app.maybe_number(device) end,
    'unsentSince', device.unsent_since, 'areaId', device.area_id, 'personId', device.person_id,
    'personNumber', (select u.user_number from public.users u where u.id = device.person_id),
    'mode', app.mode_of(device.person_id),
    'personMonitored', (select u.is_monitored from public.users u where u.id = device.person_id),
    'signedIn', (select a.name from public.device_accounts a where a.id = device.signed_in_account_id
      and (a.person_id is null or a.person_id = any (people))),
    'stopsToday', (select count(*) from public.device_events e where e.entity_id = device.entity_id and e.device_id = device.id
      and e.kind = 'tamper' and e.happened_at >= today),
    'noticeAt', (select max(n.confirmed_at) from public.notice_confirmations n where n.entity_id = device.entity_id
      and n.device_id = device.id and n.person_id = device.person_id and n.notice_version >= app.notice_of(device)),
    'accounts', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'work', a.is_work_account,
          'personId', u.id, 'person', trim(u.first_name || ' ' || coalesce(u.last_name, '')), 'mode', app.mode_of(u.id),
          'ownMode', u.mode_override is not null, 'monitored', u.is_monitored, 'inUse', a.id is not distinct from device.signed_in_account_id,
          -- Confirmed by whoever has the account now, or by its user before it was matched.
          'noticeAt', (select max(n.confirmed_at) from public.notice_confirmations n
            where n.entity_id = device.entity_id and n.account_id = a.id and n.notice_version >= app.notice_of(device)
              and (n.person_id is null or a.person_id is null or n.person_id = a.person_id)))
        order by a.created_at, app.account_name(a.name), a.id), '[]')
      from public.device_accounts a left join public.users u on u.id = a.person_id
      where a.device_id = device.id and (a.person_id is null or a.person_id = any (people))),
    -- On a multi-user device a person's own setting or role's can come first for their account.
    'screenshots', (select jsonb_build_object('level', s.level, 'minutes', s.shot_minutes, 'blur', s.blur, 'off', s.shots_off)
      from app.capture_for(device, device.person_id) s where device.device_use is not null and app.can('capture.view')
        and (device.person_id is null or exists (select from public.users u where u.id = device.person_id and u.is_monitored))),
    'hardware', (select jsonb_build_object('windows', h.windows, 'form', h.form, 'uuid', h.uuid, 'make', h.make, 'model', h.model,
        'processor', h.processor, 'memoryMb', h.memory_mb, 'disks', h.disks, 'graphics', h.graphics,
        'displays', h.displays,
        -- A row with only the Windows version is from when the device was an employee's own. The rest wasn't sent then.
        'changedAt', case when exists (select from public.device_hardware o where o.device_id = device.id and o.id <> h.id
          and num_nonnulls(o.make, o.model, o.processor, o.memory_mb, o.disks, o.graphics, o.displays) > 0)
          then h.seen_from end)
      from public.device_hardware h where h.device_id = device.id order by h.seen_from desc, h.id limit 1));
end $function$;
revoke all on function public.device_page(text, timestamp with time zone) from public, anon, authenticated, service_role;
grant execute on function public.device_page(text, timestamp with time zone) to authenticated;

create or replace function public.devices_page(show text DEFAULT 'all'::text, page integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  customer constant uuid := app.my_entity_id();
  seen constant uuid[] := app.my_device_ids();
  mine constant uuid[] := array(
    select p.id from public.devices p where p.entity_id = customer and p.id = any (seen) and p.removed_at is null);
  people constant uuid[] := app.my_person_ids();
begin
  if not (app.can('monitoring.view') and app.can('devices.view')) then
    raise exception 'forbidden';
  end if;
  return (
    with found as materialized (
      select p.id, p.location_id, l.name as location,
        row_number() over (order by lower(l.name) nulls first, l.id, p.sequence) as place
      from public.devices p left join public.locations l on l.id = p.location_id
      where p.entity_id = customer and p.id = any (mine) and case show
        when 'all' then true
        when 'waiting' then p.seat_state = 'waiting'
        when 'unassigned' then p.seat_state = 'unassigned'
        when 'offline' then p.seat_state <> 'waiting' and (coalesce(p.last_seen_at < now() - interval '2 minutes', true)
          or (p.seat_state = 'ok' and p.ownership = 'employee' and p.signed_in_account_id is null))
        else p.device_use = show end
    ),
    shown as (
      select * from found f
      where f.place > (greatest(page, 1)::bigint - 1) * 50 and f.place <= greatest(page, 1)::bigint * 50
    )
    select jsonb_build_object(
      'all', (select count(*) from public.devices p where p.entity_id = customer and p.id = any (mine)),
      'waiting', (select count(*) from public.devices p where p.entity_id = customer and p.id = any (mine)
        and p.seat_state = 'waiting'),
      'found', (select count(*) from found),
      'places', (select coalesce(jsonb_agg(jsonb_build_object('location', t.location, 'count',
            (select count(*) from found f where f.location_id is not distinct from t.location_id), 'devices', t.devices)
          order by t.first), '[]')
        from (select s.location_id, s.location, min(s.place) as first,
            jsonb_agg(app.device_card(p, people) order by s.place) as devices
          from shown s join public.devices p on p.id = s.id group by s.location_id, s.location) t)));
end $function$;

create or replace function public.people_day(on_day date, find text DEFAULT NULL::text, page integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  customer constant uuid := app.my_entity_id();
  mine constant uuid[] := app.my_person_ids();
  wanted constant text := lower(trim(coalesce(find, '')));
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  end if;
  return (
    with seen as materialized (
      select u.id, u.is_monitored, trim(u.first_name || ' ' || u.last_name) as name, u.user_number, d as figures
      from public.users u
      left join public.daily_summaries d on d.entity_id = customer and d.person_id = u.id and d.day = on_day
      where u.entity_id = customer and u.id = any (mine) and (u.status <> 'deactivated' or d.id is not null)
    ),
    found as materialized (
      select s.*, row_number() over (order by lower(s.name), s.user_number) as place from seen s
      where s.is_monitored and position(wanted in lower(s.name)) > 0
    )
    select jsonb_build_object('hidden', (select count(*) from seen s where not s.is_monitored),
      'monitored', (select count(*) from seen s where s.is_monitored), 'found', (select count(*) from found),
      'people', (select coalesce(jsonb_agg(jsonb_build_object(
          'number', f.user_number, 'name', f.name, 'title', u.title,
          'mode', app.mode_of(u.id), 'own_mode', u.mode_override is not null, 'location', l.name, 'area', a.name,
          'devices', (select count(*) from app.devices_of(u.id)), 'day', app.day_figures(f.figures), 'now', app.now_of(u.id))
        order by f.place), '[]')
        from found f
        join public.users u on u.id = f.id
        join public.locations l on l.id = u.home_location_id
        join public.areas a on a.id = u.area_id
        where f.place > (greatest(page, 1)::bigint - 1) * 50 and f.place <= greatest(page, 1)::bigint * 50)));
end $function$;

create or replace function public.person_day(who text, on_day date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  customer constant uuid := app.my_entity_id();
  mine constant uuid[] := app.my_person_ids();
  my_devices constant uuid[] := case when app.can('devices.view') then app.my_device_ids() end;
  person public.users;
  frame record;
  zone text;
  hours tstzrange;
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  end if;
  select * into person from public.users u
    where u.entity_id = customer and u.user_number = who and u.id = any (mine) and u.is_monitored;
  if person.id is null then
    return null;
  end if;
  frame := app.frame_of(customer, person.id, null, on_day);
  zone := frame.zone;
  hours := frame.hours;

  return (
    with pieces as materialized (select * from app.apps_of(customer, person.id, null, hours)),
    names as (select distinct p.kind, p.name from pieces p),
    verdicts as materialized (
      select j.* from app.judge_names(customer, frame.teams, (select array_agg(n.kind order by n.kind, n.name) from names n),
        (select array_agg(n.name order by n.kind, n.name) from names n)) j
    ),
    timed as materialized (select * from app.timed_minutes(customer, person.id, on_day, hours, zone, frame.teams)),
    slots as (
      select distinct on (k.slot) k.slot, k.kind from (
        select t.slot, t.kind, count(*) as minutes from timed t group by t.slot, t.kind) k
      order by k.slot, k.minutes desc,
        array_position(array['productive', 'neutral', 'unproductive', 'private', 'break', 'idle', 'locked'], k.kind)
    ),
    slot_devices as (
      select distinct on (k.slot) k.slot, case when p.id = any (my_devices) then p.number end as number from (
        select t.slot, t.device_id, count(*) as minutes from timed t group by t.slot, t.device_id) k
      join public.devices p on p.id = k.device_id
      order by k.slot, k.minutes desc, p.sequence
    ),
    places as (
      select p.name, p.kind = 'site' as site, v.verdict, p.detail, sum(p.seconds) as seconds
      from pieces p join verdicts v on v.kind = p.kind and v.name = p.name group by 1, 2, 3, 4
    ),
    apps as (
      select p.name, p.site, p.verdict, round(sum(p.seconds))::int as seconds,
        (array_agg(p.detail order by p.seconds desc, p.detail) filter (where p.detail is not null))[1] as detail
      from places p group by p.name, p.site, p.verdict
    ),
    listed as (select a.*, row_number() over (order by a.seconds desc, a.name) as place from apps a)
    select jsonb_build_object(
      'number', person.user_number, 'name', trim(person.first_name || ' ' || person.last_name), 'title', person.title,
      'mode', app.mode_of(person.id), 'own_mode', person.mode_override is not null,
      'location', (select l.name from public.locations l where l.id = person.home_location_id),
      'area', (select a.name from public.areas a where a.id = person.area_id),
      'teams', (select coalesce(jsonb_agg(t.name order by t.name), '[]') from public.team_members m
        join public.teams t on t.id = m.team_id where m.entity_id = customer and m.user_id = person.id),
      'time_zone', zone,
      'begins', app.minute_of((lower(hours) at time zone zone)::time), 'from_at', lower(hours), 'to_at', upper(hours),
      'private_limit', (select e.private_limit_minutes from public.entities e where e.id = customer),
      'day', (select app.day_figures(d) from public.daily_summaries d
        where d.entity_id = customer and d.person_id = person.id and d.day = on_day),
      'slots', (select coalesce(jsonb_agg(jsonb_build_object('minute', s.slot, 'kind', s.kind, 'device', p.number)
        order by s.slot), '[]') from slots s left join slot_devices p on p.slot = s.slot),
      'hours', (select coalesce(jsonb_agg(to_jsonb(h) order by h.hour), '[]') from (
        select t.hour, sum(t.keys) as keys, sum(t.clicks) as clicks from timed t
        group by t.hour having sum(t.keys + t.clicks) > 0) h),
      'apps', (select coalesce(jsonb_agg(to_jsonb(a) - 'place' order by a.place), '[]') from listed a where a.place <= 200),
      'more_apps', (select case when count(*) > 0 then jsonb_build_object('count', count(*), 'seconds', sum(a.seconds)) end
        from listed a where a.place > 200),
      'devices', case when my_devices is not null then (select coalesce(jsonb_agg(jsonb_build_object('number', p.number, 'windows_name', p.windows_name,
          'device_use', p.device_use, 'ownership', p.ownership, 'seat_state', p.seat_state, 'last_seen_at', p.last_seen_at)
        order by p.sequence), '[]') from app.devices_of(person.id) p where p.id = any (my_devices)) end,
      -- What they said they were doing while the device was idle.
      'answers', (select coalesce(jsonb_agg(jsonb_build_object('from', i.started_at, 'to', i.ended_at, 'answer', i.answer, 'note', i.note)
          order by i.started_at, i.id), '[]')
        from public.idle_answers i where i.entity_id = customer and i.person_id = person.id and i.started_at >= lower(hours)
          and i.started_at < upper(hours)),
      -- As on the page of alerts: for those who read alerts, and nobody reads those about themselves.
      'alerts', case when app.can('alerts.view') and person.id <> app.my_user_id() then (
        -- Some alerts say themselves which day they are about. One about work until midnight is raised at 00:00 of the next.
        select coalesce(jsonb_agg(jsonb_build_object('at', a.at, 'type', a.type, 'rule', a.detail ->> 'rule') order by a.at, a.id), '[]')
        from (select x.*, greatest(least(x.fired_at, upper(hours) - interval '1 minute'), lower(hours)) as at
          from public.alerts x where x.entity_id = customer and x.person_id = person.id
            and x.type <> all ((select app.gone_alert_types(customer))::text[])
            and case when x.day is null then x.fired_at >= lower(hours) and x.fired_at < upper(hours) else x.day = on_day end
          order by x.fired_at, x.id limit 200) a) end,
      'week', (select jsonb_agg(jsonb_build_object('day', g.day, 'worked', d.worked_min, 'productive', d.productive_min)
          order by g.day)
        from (select today.day - n as day from (select app.day_of(person.id, null, now()) as day) today,
          generate_series(1, 7) n) g
        left join public.daily_summaries d on d.entity_id = customer and d.person_id = person.id and d.day = g.day
          and d.state <> 'no_data')));
end $function$;

create or replace function public.place_page(in_location uuid, in_area uuid DEFAULT NULL::uuid, page integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  areas_seen constant uuid[] := app.my_area_ids();
  devices_seen uuid[];
  place public.locations;
begin
  if not (app.can('monitoring.view') and app.can('devices.view')) then
    raise exception 'forbidden';
  end if;
  devices_seen := app.my_device_ids();
  select l.* into place from public.locations l where l.entity_id = customer
    and l.id = coalesce(in_location, (select a.location_id from public.areas a where a.entity_id = customer and a.id = in_area));
  return (
    with devices as materialized (
      select p.id, p.area_id, p.sequence from public.devices p
      where p.entity_id = customer and p.location_id = place.id and p.id = any (devices_seen) and p.removed_at is null
        and (in_area is null or p.area_id = in_area)
    ),
    areas as materialized (
      select a.id, a.name, row_number() over (order by a.created_at, a.name) as turn from public.areas a
      where a.entity_id = customer and a.location_id = place.id and (in_area is null or a.id = in_area)
        and ((a.is_active and a.id = any (areas_seen)) or exists (select from devices p where p.area_id = a.id))
    ),
    listed as (
      select p.id, p.area_id, row_number() over (order by a.turn, p.sequence) as place from devices p join areas a on a.id = p.area_id
    ),
    shown as (
      select * from listed f where f.place > (greatest(page, 1)::bigint - 1) * 50 and f.place <= greatest(page, 1)::bigint * 50
    )
    select jsonb_build_object('id', place.id, 'name', place.name, 'city', place.city, 'address', place.address,
      'area', case when in_area is not null then (select a.name from areas a) end,
      'time_zone', place.time_zone, 'found', (select count(*) from devices),
      'areas', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name,
          'count', (select count(*) from devices p where p.area_id = a.id),
          'devices', (select coalesce(jsonb_agg(app.device_card(p, people) order by s.place), '[]')
            from shown s join public.devices p on p.id = s.id where s.area_id = a.id)) order by a.turn), '[]')
        from areas a
        -- An area without devices stands on the first page.
        where exists (select from shown s where s.area_id = a.id)
          or (greatest(page, 1) = 1 and not exists (select from devices p where p.area_id = a.id))))
    where exists (select from areas));
end $function$;

create or replace function public.places_list()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant public.users := app.need_right('masters.view');
  areas_seen constant uuid[] := app.my_area_ids();
  people_seen constant uuid[] := app.my_person_ids();
  devices_seen constant uuid[] := case when app.has_bought(me.entity_id, 'monitoring') then app.my_device_ids() else '{}' end;
begin
  return (
    with here as (
      select a.id, a.location_id, a.name,
        (select count(*) from public.devices p where p.entity_id = me.entity_id and p.location_id = a.location_id
          and p.area_id = a.id and p.id = any (devices_seen)) as devices,
        (select count(*) from public.users u where u.entity_id = me.entity_id and u.home_location_id = a.location_id
          and u.area_id = a.id and u.status <> 'deactivated' and u.id = any (people_seen)) as people
      from public.areas a where a.entity_id = me.entity_id and a.id = any (areas_seen)
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', l.id, 'name', l.name, 'short_name', l.short_name, 'code', l.code, 'city', l.city, 'address', l.address,
      'phone', l.phone, 'time_zone', l.time_zone, 'devices', inside.devices, 'people', inside.people, 'areas', inside.areas)
      order by l.created_at, l.name), '[]')
    from public.locations l
    cross join lateral (
      select sum(h.devices) as devices, sum(h.people) as people, jsonb_agg(
        jsonb_build_object('id', h.id, 'name', h.name, 'devices', h.devices, 'people', h.people) order by lower(h.name)) as areas
      from here h where h.location_id = l.id) inside
    where l.entity_id = me.entity_id and l.is_active and inside.areas is not null);
end $function$;

create or replace function public.places_menu()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  customer constant uuid := app.my_entity_id();
  areas_seen constant uuid[] := app.my_area_ids();
  devices_seen uuid[];
begin
  if not (app.can('monitoring.view') and app.can('devices.view')) then
    raise exception 'forbidden';
  end if;
  devices_seen := app.my_device_ids();
  return (
    with counted as materialized (
      select p.area_id, count(*) as devices, bool_or(p.seat_state <> 'ok' or coalesce(p.last_seen_at < now() - interval '2 minutes', true)
          or (p.ownership = 'employee' and p.signed_in_account_id is null)) as some_off
      from public.devices p where p.entity_id = customer and p.id = any (devices_seen) and p.removed_at is null and p.area_id is not null
      group by p.area_id
    ),
    areas as (
      select a.id, a.location_id, a.name, a.created_at, coalesce(c.devices, 0) as devices, coalesce(c.some_off, false) as some_off
      from public.areas a left join counted c on c.area_id = a.id
      where a.entity_id = customer and ((a.is_active and a.id = any (areas_seen)) or c.devices > 0)
    )
    select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'devices', a.devices, 'areas', a.areas) order by l.created_at, l.name), '[]')
    from public.locations l
    join (select a.location_id, sum(a.devices) as devices, jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'devices', a.devices,
        'some_off', a.some_off) order by a.created_at, a.name) as areas from areas a group by a.location_id) a on a.location_id = l.id
    where l.entity_id = customer and l.is_active);
end $function$;

create or replace function public.prices_save(session_hash text, typed jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  was constant public.platform_settings := (select s from public.platform_settings s for update);
  field text;
begin
  foreach field in array array['device_list_price', 'work_list_price', 'device_lowest_price', 'work_lowest_price'] loop
    perform app.need(coalesce(typed ->> field, '0') ~ '^[0-9]{1,8}(\.[0-9]{1,2})?$', field);
  end loop;
  perform app.need(typed ->> 'yearly_discount_percent' ~ '^[0-9]{1,3}(\.[0-9]{1,2})?$'
    and (typed ->> 'yearly_discount_percent')::numeric <= 100, 'yearly_discount_percent');
  perform app.need(char_length(trim(typed ->> 'support_name')) between 2 and 120, 'support_name');
  perform app.need(trim(typed ->> 'support_email') ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$', 'support_email');
  update public.platform_settings set
    device_list_price = (typed ->> 'device_list_price')::numeric, work_list_price = (typed ->> 'work_list_price')::numeric,
    device_lowest_price = (typed ->> 'device_lowest_price')::numeric,
    work_lowest_price = (typed ->> 'work_lowest_price')::numeric,
    yearly_discount_percent = (typed ->> 'yearly_discount_percent')::numeric,
    support_name = trim(typed ->> 'support_name'), support_email = lower(trim(typed ->> 'support_email'))
  where only_row;
  perform app.write_platform_audit(session.admin_id, 'Prices and support contact changed', null, null,
    to_jsonb(was) - '{only_row,updated_at}'::text[],
    (select to_jsonb(s) - '{only_row,updated_at}'::text[] from public.platform_settings s), host(session.ip), session.device);
end $function$;

create or replace function public.prints_page(page integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare
  most constant int := 1000;
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  opens constant boolean := app.can('screen_text.view');
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  end if;
  return (
    with mine as materialized (
      select j.*, row_number() over (order by j.printed_at desc, j.id) as place from (
        select a.* from (
          (select * from public.print_jobs b where b.entity_id = customer and b.printed_at > (select app.kept_from('log')) and b.person_id = any (people)
            order by b.printed_at desc, b.id limit most + 1)
          union all (select * from public.print_jobs b where b.entity_id = customer and b.printed_at > (select app.kept_from('log'))
              and b.person_id is null and b.area_id = any (places)
            order by b.printed_at desc, b.id limit most + 1)) a
        order by a.printed_at desc, a.id limit most + 1) j)
    select jsonb_build_object('found', least((select count(*) from mine), most), 'more', (select count(*) from mine) > most,
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'at', j.printed_at,
          'time_zone', coalesce(app.zone_of(j.person_id, j.device_id), 'Asia/Kolkata'), 'device', p.number, 'use', p.device_use,
          'person', (select trim(u.first_name || ' ' || u.last_name) from public.users u where u.id = j.person_id),
          'document', j.document, 'printer', j.printer, 'pages', j.pages, 'copies', j.copies, 'colour', j.is_colour, 'app', j.app_name,
          'images', case when not opens then null when not j.has_images then 'not_available' when j.printed_at <= (select app.kept_from('page')) then 'deleted'
            when exists (select from public.print_pages g where g.entity_id = customer and g.print_job_id = j.id) then 'here' when j.printed_at <= now() - interval '1 year' then 'deleted' else 'coming' end)
        order by j.place), '[]')
        from mine j join public.devices p on p.id = j.device_id
        where j.place <= most and j.place > (greatest(page, 1)::bigint - 1) * 50 and j.place <= greatest(page, 1)::bigint * 50)));
end $function$;

create function public.record_start(device uuid, screen_no integer DEFAULT 1, seconds integer DEFAULT 120)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant public.users := app.need_right('live.start');
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  on_device public.devices;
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
  select * into on_device from public.devices p where p.entity_id = me.entity_id and p.id = record_start.device for no key update;
  account := (select a.fingerprint from public.device_accounts a where a.id = on_device.signed_in_account_id);
  -- Who is at the device now decides who may record it.
  select * into who from app.credit(on_device.id, account, now());
  if account is null or who.location_id is null or not app.may_record(on_device)
    or not (case when who.person_id is null then who.area_id = any (places) else who.person_id = any (people) end) then
    raise exception 'not_found';
  elsif coalesce(on_device.last_seen_at < now() - interval '2 minutes', true) then
    raise exception 'offline';
  elsif (app.capture_for(on_device, who.person_id)).shots_off then
    raise exception 'invalid' using detail = 'off';
  end if;

  select * into clip from public.recordings r where r.entity_id = me.entity_id and r.device_id = on_device.id and r.state = 'asked'
    and r.stopped_at is null and case when r.told_at is null then r.asked_at > now() - interval '3 minutes'
      else app.ends_at(r) > now() + interval '70 seconds' end
    order by r.asked_at desc limit 1 for update;
  if clip.id is not null and app.is_of_clip(clip, account, now()) then
    passed := greatest(0, ceil(extract(epoch from now() - clip.told_at))::int);
  else
    -- One of somebody else ends at the device's next check-in.
    insert into public.recordings (entity_id, sequence, device_id, person_id, location_id, area_id, screen_no, wanted_seconds,
        reason, by_user)
      values (me.entity_id, app.next_number(me.entity_id, 'recording'), on_device.id, who.person_id, who.location_id, who.area_id,
        record_start.screen_no, record_start.seconds, 'live_view', me.id)
      returning * into clip;
  end if;
  insert into app.recording_askers as a (recording_id, user_id, wanted_seconds)
    values (clip.id, me.id, least(600, passed + record_start.seconds))
    on conflict (recording_id, user_id) do update set wanted_seconds = greatest(a.wanted_seconds, excluded.wanted_seconds);
  update public.recordings r set wanted_seconds = (select max(a.wanted_seconds) from app.recording_askers a where a.recording_id = r.id)
    where r.id = clip.id returning * into clip;
  perform app.write_audit(me.entity_id, me.id, 'Recording', 'recording', clip.id, null, null,
    format('Recorded %s from live view (%s)', on_device.number, clip.number));
  return jsonb_build_object('id', clip.id, 'number', clip.number, 'seconds', clip.wanted_seconds);
end $function$;
revoke all on function public.record_start(uuid, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.record_start(uuid, integer, integer) to authenticated;

create or replace function public.recordings_list(page integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
begin
  if not (app.can('monitoring.view') and app.can('recordings.view')) then
    raise exception 'forbidden';
  end if;
  return (
    with mine as materialized (
      select r.*, r from public.recordings r where r.entity_id = customer and r.asked_at > (select app.kept_from('recording'))
        and case when r.person_id is null then r.area_id = any (places) else r.person_id = any (people) end),
    shown as (
      select m.* from mine m order by m.asked_at desc, m.sequence desc limit 50 offset (greatest(1, least(page, 100000)) - 1) * 50)
    select jsonb_build_object('found', (select count(*) from mine), 'clips', (
      select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'number', s.number, 'at', coalesce(s.started_at, s.asked_at),
          'time_zone', coalesce(app.zone_of(s.person_id, s.device_id), 'Asia/Kolkata'), 'device', p.number,
          'person', (select trim(u.first_name || ' ' || u.last_name) from public.users u where u.id = s.person_id),
          'seconds', s.seconds,
          'state', case when s.state <> 'asked' then s.state when s.told_at is null or s.told_at > now() then 'waiting'
            when app.ends_at(s.r) > now() and (s.r).stopped_at is null then 'running' else 'sending' end,
          'device_offline', s.device_offline, 'reason', s.reason,
          'by', (select trim(u.first_name || ' ' || u.last_name) from public.users u where u.id = s.by_user))
        order by s.asked_at desc, s.sequence desc), '[]')
      from shown s join public.devices p on p.id = s.device_id)));
end $function$;

create or replace function public.rollout_all(session_hash text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  rollout constant public.program_rollouts := app.held_rollout('{running}');
begin
  update public.program_rollouts set share = 100 where id = rollout.id;
  perform app.write_platform_audit(session.admin_id, 'Update sent to all devices', null, rollout.version,
    ip => host(session.ip), device => session.device);
end $function$;

create or replace function public.rollout_resume(session_hash text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  rollout constant public.program_rollouts := app.held_rollout('{paused,stopped}');
begin
  update public.program_rollouts set state = 'running', share = 5, clean_from = clock_timestamp() where id = rollout.id;
  delete from app.rollout_devices c using public.devices p
    where c.rollout_id = rollout.id and p.id = c.device_id and app.went_silent(c.given_at, p.last_seen_at);
  perform app.write_platform_audit(session.admin_id, 'Update resumed', null, rollout.version || ' to 5% of the devices',
    ip => host(session.ip), device => session.device);
end $function$;

create or replace function public.rollout_start(session_hash text, request_id uuid, typed jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  before constant jsonb := app.answered_before(request_id);
  new_version constant text := trim(typed ->> 'version');
  fingerprint constant text := lower(trim(typed ->> 'file_hash'));
  rollout public.program_rollouts;
begin
  if before is not null then
    return;
  end if;
  perform app.need(new_version ~ '^[0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5}$', 'version');
  perform app.need(fingerprint ~ '^[0-9a-f]{64}$', 'file_hash');
  -- One at a time, or two versions could both be the newest.
  perform pg_advisory_xact_lock(hashtextextended('rollout', 0));
  if exists (select from public.program_versions v where app.version_parts(v.version) >= app.version_parts(new_version)) then
    raise exception 'duplicate: version';
  end if;
  update public.program_rollouts set state = 'replaced' where state <> 'replaced';
  insert into public.program_versions (version, file_hash) values (new_version, fingerprint);
  insert into public.program_rollouts (version) values (new_version) returning * into rollout;
  perform app.choose_first_devices(rollout);
  perform app.write_platform_audit(session.admin_id, 'Update started', null, new_version || ' to 5% of the devices',
    ip => host(session.ip), device => session.device);
  perform app.keep_answer(request_id, '{}');
end $function$;

create or replace function public.rule_preview(type text, trigger jsonb, items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant public.users := app.need_right('rules.manage');
  picked constant public.scope_items[] := app.typed_scope(me.entity_id, items);
  people constant uuid[] := app.scope_people(me.entity_id, picked, true);
  devices constant uuid[] := array(select p.id from app.scope_devices(me.entity_id, picked, people) p);
  offline text[];
  checked jsonb;
begin
  -- Half filled in, it has no number yet.
  begin
    checked := app.typed_trigger(rule_preview.type, rule_preview.trigger);
  exception when raise_exception then
    checked := null;
  end;
  offline := array(select p.number from public.devices p where p.id = any (devices) and coalesce(p.last_seen_at < now() - interval '2 minutes', true) order by p.sequence);
  return jsonb_build_object(
    'people', cardinality(people), 'devices', cardinality(devices),
    'background', (select count(*) from unnest(people) u where app.mode_of(u) = 'background'),
    'offline', to_jsonb(offline[1:3]), 'offline_count', cardinality(offline),
    'employee_owned', (select count(*) from public.devices p where p.id = any (devices) and p.ownership = 'employee'),
    'no_manager', (select count(*) from public.users u where u.id = any (people) and not exists (
      select from public.users m where m.id = u.reporting_manager_id and m.status = 'active')),
    'would_have_fired', case when checked is not null then app.would_have_fired(me.entity_id, people, devices, rule_preview.type, checked) end);
end $function$;

create or replace function public.rule_save(rule uuid, typed jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant public.users := app.need_right('rules.manage');
  was public.rules;
  now_is public.rules;
  was_facts jsonb;
  facts jsonb;
  -- What it does and what it is called, not what it watches for.
  said constant text[] := '{name,actions,emails_to,outside_addresses}';
  picked public.scope_items[];
  line record;
  addresses_before constant text[] := array(select e.outside_email from public.email_recipients e where e.entity_id = me.entity_id
    and e.rule_id = rule_save.rule and e.outside_email is not null);
  addresses_now text[];
begin
  if rule is not null then
    was := app.rule_to_change(me, rule);
    was_facts := app.rule_facts(was);
  elsif (select count(*) >= 100 from public.rules r where r.entity_id = me.entity_id and r.deleted_at is null) then
    raise exception 'limit_reached';
  end if;
  now_is := was;
  now_is.name := app.typed('name', typed ->> 'name', 1, 80);
  now_is.type := typed ->> 'type';
  perform app.need(now_is.type in ('web', 'word', 'idle', 'late', 'hours', 'usb', 'signin', 'priv', 'offline', 'pattern', 'tamper', 'clip'), 'type');
  now_is.trigger := app.typed_trigger(now_is.type, typed -> 'trigger');
  picked := app.typed_scope(me.entity_id, typed -> 'scope');
  perform app.need(exists (select from unnest(picked) i where i.side = 'include'), 'scope');
  now_is.valid_mode := typed ->> 'valid_mode';
  perform app.need(now_is.valid_mode in ('always', 'until', 'while'), 'valid');
  now_is.valid_until := case when now_is.valid_mode = 'until' then app.typed_date('valid', typed ->> 'valid_until') end;
  if now_is.valid_mode = 'until' then
    -- A rule that ended may be saved again as it is, for another word in its name.
    perform app.need(now_is.valid_until = was.valid_until
      or now_is.valid_until >= (select (now() at time zone e.time_zone)::date from public.entities e where e.id = me.entity_id), 'valid');
  end if;
  now_is.conditions := case when now_is.valid_mode = 'while' then app.typed_conditions(typed -> 'conditions') else '{}' end;
  now_is.actions := app.typed_actions(me.entity_id, now_is.type, typed -> 'actions');
  if was.id is null then
    now_is.id := gen_random_uuid();
    insert into public.scope_sets (entity_id) values (me.entity_id) returning id into now_is.scope_set_id;
    insert into public.rules (id, entity_id, sequence, name, type, trigger, scope_set_id, valid_mode, valid_until, conditions, actions)
      values (now_is.id, me.entity_id, app.next_number(me.entity_id, 'rule'), now_is.name, now_is.type, now_is.trigger, now_is.scope_set_id,
        now_is.valid_mode, now_is.valid_until, now_is.conditions, now_is.actions) returning * into now_is;
  else
    update public.rules r set name = now_is.name, type = now_is.type, trigger = now_is.trigger, valid_mode = now_is.valid_mode,
        valid_until = now_is.valid_until, conditions = now_is.conditions, actions = now_is.actions
      where r.id = was.id returning * into now_is;
    delete from public.scope_items i where i.entity_id = me.entity_id and i.scope_set_id = now_is.scope_set_id;
  end if;
  insert into public.scope_items (entity_id, scope_set_id, side, kind, target_id, location_ids, created_at)
    select me.entity_id, now_is.scope_set_id, i.side, i.kind, i.target_id, i.location_ids, i.created_at from unnest(picked) i;

  if now_is.actions ? 'email_to' then
    begin
      perform app.save_recipients(me, typed -> 'actions' -> 'email_to', now_is.id, null);
    exception when raise_exception then
      raise exception 'invalid: actions';
    end;
  else
    delete from public.email_recipients e where e.entity_id = me.entity_id and e.rule_id = now_is.id;
  end if;
  addresses_now := array(select e.outside_email from public.email_recipients e where e.entity_id = me.entity_id and e.rule_id = now_is.id
    and e.outside_email is not null);

  facts := app.rule_facts(now_is);
  if facts is distinct from was_facts then
    update public.rules r set changed_at = now(), active_since = case when (facts - said) is distinct from (was_facts - said) then now()
      else r.active_since end where r.id = now_is.id;
    perform app.write_audit(me.entity_id, me.id, case when was.id is null then 'Rule created' else 'Rule changed' end, 'rule', now_is.id,
      case when was.id is not null then app.only_changes(was_facts, facts) end,
      case when was.id is not null then app.only_changes(facts, was_facts) else facts end, now_is.name);
  end if;
  -- The trail keeps no one's address, so it says which company it is at.
  for line in select a.address, true as is_new from unnest(addresses_now) a (address) where a.address <> all (addresses_before)
      union all select a.address, false from unnest(addresses_before) a (address) where a.address <> all (addresses_now) order by 2 desc, 1 loop
    perform app.write_audit(me.entity_id, me.id, case when line.is_new then 'Rule recipient added' else 'Rule recipient removed' end, 'rule', now_is.id,
      null, null, now_is.name || ' · an address at ' || split_part(line.address, '@', 2));
  end loop;
  return jsonb_build_object('id', now_is.id, 'number', now_is.number, 'offline', (
    select count(*) from app.scope_devices(me.entity_id, picked, app.scope_people(me.entity_id, picked, true)) p
      where coalesce(p.last_seen_at < now() - interval '2 minutes', true)));
end $function$;

create or replace function public.rules_page()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare
  me constant public.users := app.need_right('rules.view');
  waiting text[];
  seen constant uuid[] := app.my_person_ids();
  -- Nobody learns here that a rule was about them.
  people constant uuid[] := array_remove(seen, me.id);
  places constant uuid[] := app.my_scope_area_ids();
  devices constant uuid[] := app.my_device_ids();
  zone constant text := (select e.time_zone from public.entities e where e.id = me.entity_id);
  yesterday constant timestamptz := ((now() at time zone zone)::date - 1)::timestamp at time zone zone;
  today constant timestamptz := (now() at time zone zone)::date::timestamp at time zone zone;
begin
  waiting := array(select distinct p.number from public.rules r
      cross join lateral (select app.items_of(r) as items offset 0) i
      cross join lateral app.scope_devices(me.entity_id, i.items, app.scope_people(me.entity_id, i.items, true)) p
    where r.entity_id = me.entity_id and p.id = any (devices) and p.last_seen_at < r.changed_at
      -- A new device, and one that comes back, hears of everything at its first check-in.
      and r.changed_at > now() - interval '30 days' order by p.number);
  return jsonb_build_object(
    'may_change', app.can('rules.manage'),
    'yesterday', (select jsonb_build_object('fired', count(*), 'notices', count(*) filter (where f.is_told)) from public.rule_fires f
        where f.entity_id = me.entity_id and f.fired_at >= yesterday and f.fired_at < today
          and case when f.person_id is null then f.area_id = any (places) else f.person_id = any (people) end)
      || (select jsonb_build_object('shots', count(*)) from public.screenshots s where s.entity_id = me.entity_id and s.rule_id is not null
        and s.taken_at >= yesterday and s.taken_at < today and case when s.person_id is null then s.area_id = any (places) else s.person_id = any (people) end)
      || (select jsonb_build_object('clips', count(*)) from public.recordings c where c.entity_id = me.entity_id and c.rule_id is not null and c.state = 'saved'
        and c.asked_at >= yesterday and c.asked_at < today and case when c.person_id is null then c.area_id = any (places) else c.person_id = any (people) end),
    'figures', (select jsonb_build_object('active', count(*) filter (where s.state = 'active'), 'not_active', count(*) filter (where s.state <> 'active'),
        'waiting', cardinality(waiting), 'waiting_devices', to_jsonb(waiting[1:3]))
      from public.rules r cross join lateral (select app.rule_state(r) as state) s where r.entity_id = me.entity_id and r.deleted_at is null),
    'rules', (select coalesce(jsonb_agg(app.rule_line(r) || jsonb_build_object('people', c.many, 'last_fired_at', l.fired_at,
          'last_fired_for', (select app.full_name(u) from public.users u where u.id = l.person_id)) order by r.sequence desc), '[]')
      from public.rules r
      cross join lateral (select count(*) as many from unnest(app.scope_people(me.entity_id, app.items_of(r), true)) p (id) where p.id = any (seen)) c
      left join lateral (select f.fired_at, f.person_id from public.rule_fires f where f.entity_id = me.entity_id and f.rule_id = r.id
        and case when f.person_id is null then f.area_id = any (places) else f.person_id = any (people) end order by f.fired_at desc limit 1) l on true
      where r.entity_id = me.entity_id and r.deleted_at is null));
end $function$;

create or replace function public.scope_preview(items jsonb, only_monitored boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant public.users := app.need_right(case when only_monitored then 'rules.manage' else 'masters.manage' end);
  picked constant public.scope_items[] := app.typed_scope(me.entity_id, items);
  people constant uuid[] := app.scope_people(me.entity_id, picked, only_monitored);
begin
  return jsonb_build_object(
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.id, 'name', app.full_name(u),
        'location', l.name, 'mode', case when u.is_monitored and app.has_bought(me.entity_id, 'monitoring') then app.mode_of(u.id) end) order by u.first_name, u.last_name)
      from public.users u join public.locations l on l.id = u.home_location_id where u.id = any (people)), '[]'),
    'devices', case when app.has_bought(me.entity_id, 'monitoring') then
      (select count(*) from app.scope_devices(me.entity_id, picked, people)) end);
end $function$;

create or replace function public.screen_text_of(kind text, id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
begin
  if not (app.can('monitoring.view') and app.can('screen_text.view')) then
    raise exception 'forbidden';
  end if;
  if kind = 'recording' then
    return (select jsonb_build_object('text', r.screen_text) from public.recordings r
      where r.entity_id = customer and r.id = screen_text_of.id and r.state = 'saved' and r.asked_at > (select app.kept_from('recording'))
        and case when r.person_id is null then r.area_id = any (places) else r.person_id = any (people) end);
  end if;
  return (select jsonb_build_object('text', s.screen_text, 'app', f.seen, 'screen', s.screen_no) from public.screenshots s
    left join lateral (select coalesce(u.site_host, u.app_name) || coalesce(' · ' || u.window_title, '') as seen from public.app_usage u
      where u.entity_id = customer and u.device_id = s.device_id and u.started_at <= s.taken_at
        and u.started_at > s.taken_at - interval '1 hour' and u.ended_at > s.taken_at and u.person_id is not distinct from s.person_id
      order by u.started_at desc limit 1) f on true
    where s.entity_id = customer and s.id = screen_text_of.id and s.taken_at > (select app.kept_from('screenshot'))
      and case when s.person_id is null then s.area_id = any (places) else s.person_id = any (people) end
      and not app.is_private(s.device_id, customer, s.taken_at));
end $function$;

create or replace function public.screen_text_search(words text, page integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  most constant int := 500;
  stop_at constant timestamptz := clock_timestamp() + interval '1.5 seconds';
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  typed constant text[] := (string_to_array(app.plain_words(left(words, 200)), ' '))[1:12];
  oldest constant timestamptz := (select app.kept_from('screenshot'));
  oldest_clip constant timestamptz := (select app.kept_from('recording'));
  -- Where it begins in the text as it was read, for the words around it.
  letter constant text := '[:alnum:]\u0300-\u036f\u0900-\u0963\u0966-\u0dff\u200c\u200d';
  as_read constant text := '(?<![' || letter || '])' || array_to_string(typed, '[^' || letter || ']+');
  -- All the words, which the index knows by itself. That they stand one after the other only the text tells.
  each_word constant tsquery := (select string_agg(quote_literal(left(t.word, 60)), ' & ' order by t.place) || ':*'
    from unnest(typed) with ordinality t (word, place) where t.word <> '')::tsquery;
  in_order constant text := ' ' || array_to_string(typed, ' ');
  one record;
  upto timestamptz := now() + interval '1 hour';
  since timestamptz;
  step interval := interval '2 hours';
  back_to timestamptz;
  hits jsonb[] := '{}';
begin
  if not (app.can('monitoring.view') and app.can('screen_text.view')) then
    raise exception 'forbidden';
  end if;
  if coalesce(typed[1], '') = '' then
    return '{"found": 0, "more": false, "back_to": null, "hits": []}';
  end if;
  while upto > oldest and cardinality(hits) <= most and back_to is null loop
    since := greatest(oldest, upto - step);
    -- The text of a picture is looked at only once the newest ones have been put first, so for no more than needed.
    for one in
      select 'screenshot' as kind, s.id, s.taken_at as at, s.device_id, s.screen_text as said from public.screenshots s
        where s.entity_id = customer and s.screen_text is not null and app.words_in(s.screen_text) @@ each_word
          and app.hour_of(s.taken_at) between app.hour_of(since) and app.hour_of(upto)
          and s.taken_at >= since and s.taken_at < upto
          and case when s.person_id is null then s.area_id = any (places) else s.person_id = any (people) end
      union all
      select 'recording', r.id, r.started_at, null, r.screen_text from public.recordings r
        where r.entity_id = customer and r.screen_text is not null and app.words_in(r.screen_text) @@ each_word
          and r.started_at >= since and r.started_at < upto and r.asked_at > oldest_clip
          and case when r.person_id is null then r.area_id = any (places) else r.person_id = any (people) end
      order by at desc, id
    loop
      if (cardinality(typed) = 1 or strpos(' ' || app.plain_words(one.said), in_order) > 0)
        and (one.device_id is null or not app.is_private(one.device_id, customer, one.at))
      then
        hits := hits || jsonb_build_object('kind', one.kind, 'id', one.id, 'at', one.at);
        exit when cardinality(hits) > most;
      end if;
      if clock_timestamp() > stop_at then
        back_to := one.at;
        exit;
      end if;
    end loop;
    if back_to is null and since > oldest and cardinality(hits) <= most and clock_timestamp() > stop_at then
      back_to := since;
    end if;
    upto := since;
    step := step * 2;
  end loop;
  return (
    with shown as (
      select h.place, h.hit ->> 'kind' as kind, (h.hit ->> 'id')::uuid as id, (h.hit ->> 'at')::timestamptz as at
      from unnest(hits) with ordinality h (hit, place)
      where h.place <= most and h.place > (greatest(page, 1)::bigint - 1) * 50 and h.place <= greatest(page, 1)::bigint * 50
    ),
    whole as (
      select h.place, h.kind, h.id, h.at, s.device_id, s.person_id, s.screen_text, null::text as number, null::int as seconds
        from shown h join public.screenshots s on s.entity_id = customer and s.id = h.id and s.taken_at = h.at where h.kind = 'screenshot'
      union all
      select h.place, h.kind, h.id, h.at, r.device_id, r.person_id, r.screen_text, r.number, r.seconds
        from shown h join public.recordings r on r.id = h.id where h.kind = 'recording'
    )
    select jsonb_build_object('found', least(cardinality(hits), most), 'more', cardinality(hits) > most, 'back_to', back_to,
      'hits', (select coalesce(jsonb_agg(jsonb_build_object('kind', w.kind, 'id', w.id, 'at', w.at,
          'time_zone', coalesce(app.zone_of(w.person_id, w.device_id), 'Asia/Kolkata'), 'device', p.number,
          'person', (select trim(u.first_name || ' ' || u.last_name) from public.users u where u.id = w.person_id),
          'text', substr(w.screen_text, greatest(1, b.begins - 60), 200), 'cut', b.begins > 61,
          'number', w.number, 'seconds', w.seconds) order by w.place), '[]')
        from whole w join public.devices p on p.id = w.device_id
        cross join lateral (select regexp_instr(w.screen_text, as_read, 1, 1, 0, 'i') as begins) b)));
end $function$;

create or replace function public.screenshot_blur(screenshot uuid, reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant public.users := app.need_right('screenshots.view');
  why constant text := app.typed('reason', reason, 3, 300);
  shot public.screenshots;
  made app.blurs;
begin
  if app.my_role_base() <> 'super_admin' then
    raise exception 'forbidden';
  end if;
  select * into shot from public.screenshots s where s.entity_id = me.entity_id and s.id = screenshot
    and s.taken_at > (select app.kept_from('screenshot')) and not s.is_blurred;
  if shot.id is null then
    raise exception 'not_found';
  end if;
  insert into app.blurs (entity_id, screenshot_id, by_user, reason, file_path, thumb_path)
    values (me.entity_id, shot.id, me.id, why, app.new_path(me.entity_id, shot.device_id, shot.taken_at, 'webp'),
      app.new_path(me.entity_id, shot.device_id, shot.taken_at, 'webp'))
    returning * into made;
  -- If the copy is never used, it goes.
  insert into app.old_files (path, delete_after)
    values (made.file_path, now() + interval '1 hour'), (made.thumb_path, now() + interval '1 hour');
  return jsonb_build_object('blur', made.id, 'path', shot.file_path, 'thumb_path', shot.thumb_path,
    'new_path', made.file_path, 'new_thumb_path', made.thumb_path);
end $function$;

create or replace function public.screenshot_blurred(blur uuid, bytes integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  made app.blurs;
  was public.screenshots;
begin
  delete from app.blurs b where b.id = blur returning * into made;
  select * into was from public.screenshots s where s.entity_id = made.entity_id and s.id = made.screenshot_id and not s.is_blurred
    for update;
  if was.id is null then
    return false;
  end if;
  update public.screenshots s set is_blurred = true, blur_reason = made.reason, file_path = made.file_path,
      thumb_path = made.thumb_path, bytes = screenshot_blurred.bytes
    where s.entity_id = was.entity_id and s.id = was.id;
  delete from app.old_files o where o.path in (made.file_path, made.thumb_path);
  -- The server deletes the original at once. It is deleted again when the device's upload link, if any, has surely ended.
  insert into app.old_files (path, delete_after)
    values (was.file_path, now() + interval '10 minutes'), (was.thumb_path, now() + interval '10 minutes');
  perform app.write_audit(was.entity_id, made.by_user, 'Blur', 'screenshot', was.id, null, null,
    'Blurred one screenshot · reason: ' || made.reason);
  return true;
end $function$;

create or replace function public.search_all(words text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me public.users;
  asked constant text := lower(trim(left(words, 100)));
  digits constant text := replace(asked, ' ', '');
  worker constant boolean := (app.work_person(app.my_user_id())).id is not null;
  is_employee boolean;
  people constant uuid[] := app.my_person_ids();
  -- Who may read usernames in User Master may also find a person by one.
  knows_usernames constant boolean := app.can('masters.view');
  devices uuid[];
begin
  select u.* into me from public.users u where u.id = app.my_user_id();
  if me.id is null then
    raise exception 'forbidden';
  end if;
  is_employee := (select r.base = 'employee' from public.roles r where r.id = me.role_id);
  if app.can('monitoring.view') and app.can('devices.view') then
    devices := app.my_device_ids();
  end if;
  return jsonb_build_object(
    'people', case when not is_employee then (
      select jsonb_build_object('found', count(*), 'listed', coalesce(jsonb_agg(jsonb_build_object('name', f.name,
        'number', f.user_number, 'title', f.title, 'is_monitored', f.is_monitored) order by f.turn) filter (where f.turn <= 12), '[]'))
      from (
        select app.full_name(u) as name, u.user_number, u.title, u.is_monitored,
          row_number() over (order by lower(app.full_name(u)), u.id) as turn
        from public.users u left join public.user_logins l on l.entity_id = u.entity_id and l.user_id = u.id
        where u.entity_id = me.entity_id and u.id = any (people) and u.status <> 'deactivated' and asked <> ''
          and strpos(lower(concat_ws(' ', app.full_name(u), case when knows_usernames then l.username end, u.user_number, u.title)), asked) > 0) f) end,
    'devices', case when devices is not null and not is_employee then (
      select jsonb_build_object('found', count(*), 'listed', coalesce(jsonb_agg(jsonb_build_object('number', f.number,
        'name', f.windows_name, 'place', f.place) order by f.turn) filter (where f.turn <= 12), '[]'))
      from (
        select p.number, p.windows_name, app.area_words(p.area_id) as place, row_number() over (order by p.number) as turn
        from public.devices p
        where p.entity_id = me.entity_id and p.id = any (devices) and asked <> ''
          and (strpos(lower(concat_ws(' ', p.number, p.windows_name)), asked) > 0
            or strpos(lower(p.number), regexp_replace(asked, '^device-', 'dev-')) > 0
            -- A device ID, or its last digits, with or without its spaces.
            or (digits ~ '^[0-9]{6,16}$' and right((select d.number from app.machines d where d.entity_id = p.entity_id and d.id = p.machine_id), length(digits)) = digits))) f) end,
    'tasks', case when worker then (
      select jsonb_build_object('found', count(*), 'listed', coalesce(jsonb_agg(jsonb_build_object('code', f.code,
        'title', f.title) order by f.turn) filter (where f.turn <= 12), '[]'))
      from (
        select t.code, t.title, row_number() over (order by lower(t.code) <> asked, t.status = 'done', t.code) as turn
        from app.my_live_tasks(me) t
        where asked <> '' and strpos(lower(t.code || ' ' || t.title), asked) > 0) f) end);
end $function$;

create or replace function public.seats_decide(session_hash text, request uuid, approve boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  session constant public.platform_sessions := app.console_writer(session_hash);
  company constant public.entities := app.held_customer((select entity_id from public.seat_requests where id = request));
  asked public.seat_requests;
begin
  perform app.need(approve is not null, 'approve');
  update public.seat_requests set state = case when approve then 'approved' else 'declined' end, decided_at = now()
    where id = request and state = 'waiting' returning * into asked;
  if asked.id is null then
    if (select r.state = case when approve then 'approved' else 'declined' end from public.seat_requests r where r.id = request) then
      return;
    end if;
    raise exception 'in_use';
  end if;
  if approve then
    -- A plan that lost a part since the request gets no seats for it.
    update public.subscriptions s set
      device_seats = case when s.device_seats > 0 then least(s.device_seats + asked.device_seats, 100000) else 0 end,
      work_seats = case when s.work_seats > 0 then least(s.work_seats + asked.work_seats, 100000) else 0 end
      where s.entity_id = company.id and s.status = 'active'
        and s.term_start >= (app.current_term(company.id)).term_start;
  end if;
  perform app.write_both_audits(session, company.id, case when approve then 'Seats approved' else 'Seats declined' end,
    app.request_words(asked));
  perform app.email_super_admins(company.id, case when approve then 'seats_approved' else 'seats_declined' end,
    jsonb_build_object('number', asked.number, 'device_seats', asked.device_seats, 'work_seats', asked.work_seats));
end $function$;

create function public.seats_request(request_id uuid, device_seats integer, work_seats integer)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  customer constant uuid := app.my_entity_id();
  term public.subscriptions;
  asked public.seat_requests;
begin
  if customer is null or not app.can('subscription.manage') then
    raise exception 'forbidden';
  end if;
  perform app.need(request_id is not null, 'request');
  perform app.hold_seats(customer);
  select * into asked from public.seat_requests r
    where r.entity_id = customer and r.id = request_id;
  if asked.id is not null then
    return asked.number;
  end if;
  term := app.current_term(customer);
  perform app.need(term.id is not null and device_seats between 0 and 10000 and device_seats + work_seats <> 0
    and (device_seats = 0 or term.device_seats > 0), 'device_seats');
  perform app.need(work_seats between 0 and 10000 and (work_seats = 0 or term.work_seats > 0), 'work_seats');
  if (select count(*) >= 5 from public.seat_requests r where r.entity_id = customer and r.state = 'waiting') then
    raise exception 'limit_reached';
  end if;
  insert into public.seat_requests (id, entity_id, sequence, requested_by, device_seats, work_seats)
    values (request_id, customer, app.next_number(customer, 'seat_request'), app.my_user_id(),
      seats_request.device_seats, seats_request.work_seats)
    returning * into asked;
  perform app.write_audit(customer, app.my_user_id(), 'Seats requested', 'seat_request', asked.id, null, null,
    app.request_words(asked));
  perform app.email_product_admins('seats_requested', jsonb_build_object('number', asked.number,
    'company', (select name from public.entities where id = customer), 'device_seats', asked.device_seats, 'work_seats', asked.work_seats));
  return asked.number;
end $function$;
revoke all on function public.seats_request(uuid, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.seats_request(uuid, integer, integer) to authenticated;

create or replace function public.shots_day(who text, on_day date, hour integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
  places constant uuid[] := app.my_scope_area_ids();
  choices jsonb;
  chosen jsonb;
  person uuid;
  device public.devices;
  zone text;
  hours tstzrange;
  setting public.capture_settings;
  expired boolean;
  chosen_hour int := shots_day.hour;
  answer jsonb;
begin
  if not (app.can('monitoring.view') and app.can('screenshots.view')) then
    raise exception 'forbidden';
  end if;
  select jsonb_agg(jsonb_build_object('key', c.key, 'name', c.name, 'id', c.id) order by c.rank, lower(c.name), c.key) into choices
  from (
    select 1 as rank, u.user_number as key, trim(u.first_name || ' ' || u.last_name) as name, u.id from public.users u
      where u.entity_id = customer and u.id = any (people)
        -- Someone who left isn't in the list, but their own page still leads here.
        and ((u.is_monitored and u.status <> 'deactivated') or u.user_number = who)
    union all
    select 2, p.number, p.number || ' · ' || p.windows_name, p.id from public.devices p
      where p.entity_id = customer and ((p.person_id is null and p.device_use is not null and p.area_id = any (places))
        -- It may have had another use, or stood elsewhere, on that day.
        or exists (select from public.screenshots s where s.entity_id = customer and s.device_id = p.id and s.person_id is null
          and s.taken_at >= on_day - interval '1 day' and s.taken_at < on_day + interval '2 days'
          and s.area_id = any (places)))) c;
  if who is null then
    chosen := choices -> 0;
  else
    select c into chosen from jsonb_array_elements(choices) c where c ->> 'key' = who;
  end if;
  if chosen is null then
    -- Nobody to show, which is not the same as someone who can't be shown.
    return case when who is null then '{"choices": []}'::jsonb end;
  end if;

  select * into device from public.devices p where p.entity_id = customer and p.id = (chosen ->> 'id')::uuid;
  if device.id is null then
    person := (chosen ->> 'id')::uuid;
    -- The settings can differ between a person's devices. The one used last is the one that counts here.
    select * into device from app.devices_of(person) p order by p.last_seen_at desc nulls last, p.number limit 1;
  end if;
  zone := coalesce(app.zone_of(person, case when person is null then device.id end), 'Asia/Kolkata');
  hours := app.hours_of(person, case when person is null then device.id end, on_day);
  setting := app.capture_for(device, person);
  expired := upper(hours) <= (select app.kept_from('screenshot'));

  with shots as materialized (
    select s.*, extract(hour from s.taken_at at time zone zone)::int as hour from (
      select * from public.screenshots a where person is not null and a.entity_id = customer and a.person_id = person
        and a.taken_at >= lower(hours) and a.taken_at < upper(hours)
      union all
      select * from public.screenshots a where person is null and a.entity_id = customer and a.device_id = device.id and a.person_id is null
        and a.area_id = any (places) and a.taken_at >= lower(hours) and a.taken_at < upper(hours)) s
    where s.taken_at > (select app.kept_from('screenshot')) and not app.is_private(s.device_id, customer, s.taken_at)
  ),
  locked_minutes as (
    select m.device_id, m.minute_at, m.minute_at - row_number() over (partition by m.device_id order by m.minute_at) * interval '1 minute' as together
    from app.minutes_of(customer, person, case when person is null then device.id end, hours) m
    where m.state = 'locked' and not setting.shots_off and not expired and (person is not null or m.area_id = any (places))
  ),
  -- Each hour's part of a stretch in which at least one picture was due.
  locked as (
    select min(g.minute_at) as from_at, count(*) as minutes, g.device_id, g.hour
    from (select l.*, extract(hour from l.minute_at at time zone zone)::int as hour,
        count(*) over (partition by l.device_id, l.together) as whole from locked_minutes l) g
    where g.whole >= setting.shot_minutes
    group by g.device_id, g.hour, g.together
  ),
  at_hour as (
    select coalesce(chosen_hour, (select s.hour from shots s order by s.taken_at limit 1), (select l.hour from locked l order by l.from_at limit 1)) as hour
    -- A day without any has no hour, whichever was asked for.
    where exists (select from shots) or exists (select from locked)
  ),
  shown as (
    select s.* from shots s, at_hour h where s.hour = h.hour order by s.taken_at, s.screen_no, s.id limit 500
  )
  select jsonb_build_object(
    'begins', app.minute_of((lower(hours) at time zone zone)::time),
    'hour', (select h.hour from at_hour h),
    'hours', (select coalesce(jsonb_agg(jsonb_build_object('hour', c.hour, 'shots', c.shots) order by c.since), '[]')
      from (select coalesce(s.hour, l.hour) as hour, count(s.id) as shots, least(min(s.taken_at), min(l.since)) as since
        from shots s full join (select k.hour, min(k.from_at) as since from locked k group by k.hour) l on l.hour = s.hour group by 1) c),
    'screens', (select coalesce(jsonb_agg(jsonb_build_object('device', c.number, 'screen', c.screen_no) order by c.number, c.screen_no), '[]')
      from (select distinct p.number, s.screen_no from shots s join public.devices p on p.id = s.device_id) c),
    'shots', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'at', s.taken_at, 'device', p.number, 'screen', s.screen_no,
        'thumb_path', s.thumb_path, 'blurred', s.is_blurred,
        'idle', exists (select from public.activity_minutes m where m.entity_id = customer and m.device_id = s.device_id
          and m.minute_at = date_trunc('minute', s.taken_at) and m.state = 'idle'),
        'app', coalesce(f.site_host, f.app_name), 'title', f.window_title) order by s.taken_at, s.screen_no, s.id), '[]')
      from shown s join public.devices p on p.id = s.device_id
      left join lateral (select u.app_name, u.site_host, u.window_title from public.app_usage u
        where u.entity_id = customer and u.device_id = s.device_id and u.started_at <= s.taken_at
          and u.started_at > s.taken_at - interval '1 hour' and u.ended_at > s.taken_at and u.person_id is not distinct from s.person_id
        order by u.started_at desc limit 1) f on true),
    'locked', (select coalesce(jsonb_agg(jsonb_build_object('from', l.from_at, 'minutes', l.minutes, 'device', p.number)
        order by l.from_at, p.number), '[]')
      from locked l join at_hour h on h.hour = l.hour join public.devices p on p.id = l.device_id)) into answer;

  return answer || jsonb_build_object(
    'choices', (select jsonb_agg(c - 'id') from jsonb_array_elements(choices) c),
    'key', chosen ->> 'key', 'name', chosen ->> 'name', 'time_zone', zone, 'expired', expired,
    'off', setting.shots_off, 'blur', setting.blur,
    -- Where a setting comes from is told to those who may see the settings.
    'setting', case when app.can('capture.view') and device.id is not null then
      jsonb_build_object('level', setting.level, 'minutes', setting.shot_minutes, 'use', device.device_use,
        'location', (select l.name from public.locations l where l.id = device.location_id)) end);
end $function$;

create or replace function public.subscription()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  customer constant uuid := app.my_entity_id();
  term public.subscriptions;
begin
  if customer is null or not app.can('subscription.view') then
    raise exception 'forbidden';
  end if;
  term := app.current_term(customer);
  if term.id is null then
    return null;
  end if;
  return jsonb_build_object('plan', term.plan, 'currency', term.currency, 'discount_percent', term.discount_percent,
    'device_seats', term.device_seats, 'device_price', term.device_price, 'work_seats', term.work_seats, 'work_price', term.work_price,
    'monthly_total',
      round((term.device_seats * term.device_price + term.work_seats * term.work_price) * (100 - term.discount_percent) / 100, 2),
    'devices_used', (select count(*) from public.devices p where p.entity_id = customer and p.seat_state = 'ok'),
    'devices_waiting', (select count(*) from public.devices p where p.entity_id = customer and p.seat_state = 'waiting'
      and app.has_bought(customer, 'monitoring')),
    'work_used', app.work_seats_used(customer),
    'paid_until', (select max(p.covers_until) from public.payments p where p.entity_id = customer and p.status = 'paid'),
    'overdue', (app.late_invoice_of(customer)).id is not null,
    'requests', (
      select coalesce(jsonb_agg(jsonb_build_object('number', r.number, 'at', r.created_at,
        'by', concat_ws(' ', u.first_name, u.last_name), 'device_seats', r.device_seats, 'work_seats', r.work_seats,
        'state', r.state) order by r.sequence desc), '[]')
      from (select * from public.seat_requests where entity_id = customer order by sequence desc limit 50) r
      join public.users u on u.id = r.requested_by));
end $function$;

create or replace function public.summary_day(on_day date, in_team uuid DEFAULT NULL::uuid, page integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  customer constant uuid := app.my_entity_id();
  me constant uuid := app.my_user_id();
  my_base constant text := (app.role_of(me)).base;
  mine constant uuid[] := app.my_person_ids();
  my_teams constant uuid[] := app.my_team_ids();
  -- What the task-vs-activity check left open that day. Nothing for someone who can't open that page.
  worker constant public.users := app.work_person(me);
  flags jsonb;
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  end if;
  if worker.id is not null and app.can('checks.view') then
    with open_ones as materialized (
      select f.*, row_number() over (order by f.started_at, f.who, f.person_id, f.name) as place from app.found_on(worker, on_day) f
      where f.is_open and (in_team is null or (in_team = any (my_teams)
        and exists (select from public.team_members m where m.entity_id = customer and m.team_id = in_team and m.user_id = f.person_id)))
    )
    select jsonb_build_object('found', count(*), 'lines', coalesce(jsonb_agg(jsonb_build_object('id', o.line -> 'id', 'who', o.who, 'code', o.code,
        'app', o.name, 'minutes', o.line -> 'minutes', 'tier', o.line -> 'tier',
        'limit', case when o.line ->> 'tier' = 'not_allowed' then w.short_minutes else w.long_minutes end) order by o.place)
        filter (where o.place <= 20), '[]'))
      into flags from open_ones o
      left join lateral (select l.* from public.users u, public.tasks t, app.limits_for(u, t) l
        where o.place <= 20 and u.id = o.person_id and t.id = o.task_id) w on true;
  end if;
  return (
    with everyone as materialized (
      select u.id, trim(u.first_name || ' ' || u.last_name) as name, u.user_number, l.time_zone, d as figures,
        case
          when d.first_at is not null and d.is_late then 'late'
          when d.first_at is not null then case when d.is_late is null then 'worked' else 'on_time' end
          when d.private_min > 0 then 'private'
          when d.state = 'no_data' then 'no_data'
          when exists (select from public.device_assignments a where a.entity_id = customer and a.person_id = u.id
            and a.starts_at < (on_day + 1)::timestamp at time zone l.time_zone
            and coalesce(a.ends_at > on_day::timestamp at time zone l.time_zone, true)) then 'missing'
          else 'no_device' end as status,
        in_team is null or (in_team = any (my_teams)
          and exists (select from public.team_members m where m.entity_id = customer and m.team_id = in_team and m.user_id = u.id)) as is_asked
      from public.users u
      join public.locations l on l.id = u.home_location_id
      left join public.daily_summaries d on d.entity_id = customer and d.person_id = u.id and d.day = on_day
      where u.entity_id = customer and u.id = any (mine) and u.is_monitored and (u.status <> 'deactivated' or d.first_at is not null)
    ),
    seen as (select * from everyone e where e.is_asked),
    -- A day on which nobody at all had any time, such as a holiday. Nobody is called missing then.
    quiet as materialized (select not exists (select from everyone e where e.status in ('late', 'on_time', 'worked', 'private')) as is_quiet),
    totals as materialized (
      select count(*) as people, count(*) filter (where s.status in ('late', 'on_time', 'worked')) as worked,
        round(avg((s.figures).worked_min) filter (where s.status in ('late', 'on_time', 'worked'))) as average,
        round(avg(100.0 * (s.figures).productive_min / (s.figures).worked_min) filter (where (s.figures).worked_min > 0)) as productive,
        count(*) filter (where s.status = 'late') as late,
        count(*) filter (where s.status in ('late', 'missing', 'no_data')) as noted,
        count(*) filter (where s.status = 'no_data') as silent
      from seen s
    ),
    listed as (
      select s.*, row_number() over (order by (s.figures).worked_min desc nulls last, lower(s.name), s.user_number) as place from seen s
    ),
    noted as (
      select s.*, row_number() over (order by array_position(array['late', 'missing', 'no_data'], s.status), lower(s.name), s.user_number) as place
      from seen s where s.status in ('late', 'missing', 'no_data')
    )
    select jsonb_build_object(
      'teams', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by lower(t.name)), '[]')
        from public.teams t where t.entity_id = customer and t.id = any (my_teams)),
      'manages_no_team', my_base in ('manager', 'view_only')
        and not exists (select from public.teams t where t.entity_id = customer and t.manager_id = me),
      'people', t.people, 'worked', t.worked, 'average', t.average, 'productive', t.productive, 'late', t.late, 'noted', t.noted,
      'quiet', q.is_quiet, 'silent', t.silent, 'flags', flags,
      'rows', case when q.is_quiet then '[]' else (select coalesce(jsonb_agg(jsonb_build_object(
          'number', s.user_number, 'name', s.name, 'title', u.title, 'area', a.name, 'time_zone', s.time_zone,
          'status', s.status, 'day', app.day_figures(s.figures),
          'begins', coalesce(app.minute_of(((s.figures).day_from at time zone coalesce((s.figures).time_zone, s.time_zone))::time), 0),
          'marks', case when (s.figures).day is not null then coalesce((s.figures).marks, app.day_marks(customer, s.id, on_day)) end) order by s.place), '[]')
        from listed s join public.users u on u.id = s.id join public.areas a on a.id = u.area_id
        where s.place > (greatest(page, 1)::bigint - 1) * 50 and s.place <= greatest(page, 1)::bigint * 50) end,
      'late_or_missing', case when q.is_quiet then '[]' else (select coalesce(jsonb_agg(jsonb_build_object(
          'number', s.user_number, 'name', s.name, 'time_zone', s.time_zone, 'status', s.status, 'first_at', (s.figures).first_at,
          'shift_from', (s.figures).shift_from, 'shift_to', (s.figures).shift_to,
          'last_seen_at', case when s.status = 'no_data' then (select max(p.last_seen_at) from app.devices_of(s.id) p) end) order by s.place), '[]')
        from noted s where s.place <= 20) end)
    from totals t cross join quiet q);
end $function$;

create or replace function public.timer_resume(timer_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant public.users := app.need_work();
  entry constant public.timer_entries := app.timer_to_change(me, timer_id, false);
  kind constant text := app.open_kind(entry);
  at constant timestamptz := app.clock();
begin
  if kind = 'work' then
    return;
  end if;
  perform app.not_in_private(me.id);
  perform app.switch_timer(entry, 'work', at);
  if kind in ('idle', 'private') then
    -- The person says that they are there, so what the device said before isn't true any more. If it sends other minutes of that
    -- time later, those count.
    update public.timer_entries e set resumed_at = at, resumes = e.resumes || at where e.id = entry.id;
  end if;
  perform app.note_timer(me, entry, 'Task timer resumed');
end $function$;

create or replace function public.timer_start(task_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me public.users := app.need_work();
  task public.tasks;
  entry public.timer_entries;
  other text;
  did text := 'started';
begin
  -- The project first, so that it isn't archived meanwhile.
  perform from public.projects p
    where p.id = (select t.project_id from public.tasks t where t.id = timer_start.task_id and t.entity_id = me.entity_id)
    for share;
  task := app.task_to_change(me, timer_start.task_id, true);
  if task.status = 'done' or task.archived_at is not null
    or exists (select from public.projects p where p.id = task.project_id and p.archived_at is not null) then
    raise exception 'not_open';
  end if;
  -- Then the person, so that they aren't deactivated meanwhile.
  perform from public.users u where u.id = me.id for key share;
  me := app.need_work();
  -- Two tabs at the same moment come one after the other.
  perform pg_advisory_xact_lock(hashtextextended('timer ' || me.id, 0));
  perform app.not_in_private(me.id);
  select e.* into entry from public.timer_entries e
    where e.entity_id = me.entity_id and e.person_id = me.id and e.state <> 'stopped' for no key update;
  if entry.id is not null then
    entry := app.settle_timer(entry, app.clock());
  end if;
  if entry.state <> 'stopped' and entry.task_id = task.id then
    did := case when entry.state = 'running' then 'running' else 'resumed' end;
    if did = 'resumed' then
      perform public.timer_resume(entry.id);
    end if;
  else
    if entry.state <> 'stopped' then
      perform app.end_timer(entry, app.clock(), 'other_task');
      other := (select t.code from public.tasks t where t.id = entry.task_id);
    end if;
    insert into public.timer_entries (entity_id, task_id, person_id, started_at, state)
      values (me.entity_id, task.id, me.id, app.clock(), 'running') returning * into entry;
    insert into public.timer_segments (entity_id, timer_entry_id, from_at, kind)
      values (me.entity_id, entry.id, entry.started_at, 'work');
    -- From now on the device says when it is idle, if it should.
    perform app.settle_timer(entry, entry.started_at);
    perform app.note_timer(me, entry, 'Task timer started');
  end if;
  if task.status = 'todo' then
    perform app.task_save(task.id, '{"status": "in_progress"}', false);
  end if;
  return jsonb_build_object('did', did, 'code', task.code, 'stopped', other);
end $function$;

create or replace function public.uninstall_list(page integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me constant public.users := app.need_right('devices.manage');
  mine constant uuid[] := app.my_device_ids();
begin
  if not app.can('monitoring.view') then
    raise exception 'forbidden';
  end if;
  return jsonb_build_object(
    'found', (select count(*) from public.uninstall_requests r where r.entity_id = me.entity_id and r.device_id = any (mine)),
    'requests', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'number', r.number, 'device', p.number, 'at', r.asked_at,
        'typed', r.typed_number, 'tries', r.tries, 'state', r.state, 'reason', r.reason,
        'approver', trim(u.first_name || ' ' || coalesce(u.last_name, '')), 'mine', coalesce(r.approver_id = me.id, false),
        'open', app.can_be_approved(r), 'late', r.asked_at <= now() - interval '24 hours', 'unsent', r.code_unsent) order by r.asked_at desc, r.sequence desc), '[]')
      from (select * from public.uninstall_requests q where q.entity_id = me.entity_id and q.device_id = any (mine)
        order by q.asked_at desc, q.sequence desc limit 50 offset (greatest(page, 1)::bigint - 1) * 50) r
      join public.devices p on p.id = r.device_id left join public.users u on u.id = r.approver_id));
end $function$;

create or replace function public.wake_channels(ids uuid[])
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(array_agg(w.name), '{}') from app.wake_channels w
    where w.device_id = any (ids) or w.device_id in (select s.device_id from public.live_view_sessions s where s.id = any (ids)
      union all select r.device_id from public.recordings r where r.id = any (ids)
      union all select u.device_id from public.uninstall_requests u where u.id = any (ids));
$function$;

-- Nothing may be left under an old name. If something is, the whole change is undone and the site goes on as before.
do $$
declare left_over text;
begin
  select string_agg(found.name, ', ') into left_over from (
    -- An index keeps the column names of the day it was made, and nobody can change those.
    select c.relname || coalesce('.' || a.attname, '') as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
      left join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
      where n.nspname in ('app', 'public') and c.relkind not in ('i', 'I') and (c.relname || '.' || coalesce(a.attname, '')) ~ '(?<![a-z])pcs?(?![a-z])'
    union all select k.conname from pg_constraint k join pg_namespace n on n.oid = k.connamespace
      where n.nspname in ('app', 'public') and (k.conname ~ '(?<![a-z])pcs?(?![a-z])' or pg_get_constraintdef(k.oid) ~ '(?<![A-Za-z])pcs?(?![a-z])')
    union all select t.tgname from pg_trigger t where t.tgname ~ '(?<![a-z])pcs?(?![a-z])'
    union all select p.polname from pg_policy p
      where concat(p.polname, pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid)) ~ '(?<![A-Za-z])pcs?(?![a-z])'
    union all select f.proname from pg_proc f join pg_namespace n on n.oid = f.pronamespace
      where n.nspname in ('app', 'public') and concat(f.proname, ' ', f.proargnames::text, ' ', f.prosrc) ~ '(?<![A-Za-z])(pcs?|PCs?)(?![A-Za-z]|-)'
  ) found;
  if left_over is not null then
    raise exception 'Still under an old name: %', left_over;
  end if;
end $$;

notify pgrst, 'reload schema';
