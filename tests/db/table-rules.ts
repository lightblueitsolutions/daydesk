import type { Query } from "./client";

/** Product-wide tables (04-architecture.md section 4, marked P). They have no customer, and nobody reads them. */
const productWide = [
  "announcements",
  "platform_admins",
  "platform_audit",
  "platform_backup_codes",
  "platform_sessions",
  "platform_settings",
  "platform_sign_ins",
  "product_identity",
  "program_rollouts",
  "program_versions",
  "retired_org_ids",
  "retired_user_numbers",
];

/** Functions a visitor who hasn't signed in may run. Each one is explained in docs/security-review.md. */
const openToVisitors = [
  "ai_use(text,text,jsonb)",
  "device_check_in(text,integer,text,timestamp with time zone,jsonb,timestamp with time zone,boolean)",
  "device_clip_link(text,uuid,timestamp with time zone,text,integer,integer,integer,uuid)",
  "device_enrol(uuid,text,text,text,text,jsonb)",
  "device_live_answer(text,uuid,text,integer,text,text)",
  "device_live_pictures(text,uuid,text,jsonb,jsonb)",
  "device_media_done(text,uuid,text)",
  "device_page_link(text,uuid,uuid,integer,integer)",
  "device_judge(text,text,jsonb)",
  "device_uninstall_code(text,uuid,text)",
  "device_uninstall_done(text,uuid)",
  "device_uninstall_request(text,uuid,text,timestamp with time zone,boolean)",
  "device_update_link(text,text)",
  "device_upload_batch(text,uuid,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)",
  "device_upload_link(text,uuid,text,timestamp with time zone,text,integer,integer,integer,boolean,text,uuid)",
  "sign_in_start(text,text)",
];

/** Functions a signed-in person may run. Each one checks who is asking, or only tells people about themselves. */
const openToSignedIn = [
  "app.can(text)",
  "app.my_area_ids()",
  "app.my_budget_project_ids()",
  "app.my_company_has(text)",
  "app.my_gone_alert_types()",
  "app.my_gone_events()",
  "app.my_gone_notices()",
  "app.my_gone_reports()",
  "app.my_entity_id()",
  "app.my_location_ids()",
  "app.my_device_ids()",
  "app.my_person_ids()",
  "app.my_profile_ids()",
  "app.my_project_ids()",
  "app.my_role_base()",
  "app.my_scope_area_ids()",
  "app.my_task_ids()",
  "app.my_team_ids()",
  "app.my_user_id()",
  "app.sees_everyone()",
  "ai_activity_download()",
  "ai_activity_page(boolean,integer,text,uuid,date,date,integer)",
  "ai_allow(uuid,text,text)",
  "ai_asks(uuid,text)",
  "ai_disconnect(uuid,boolean)",
  "ai_figures(boolean)",
  "ai_mine()",
  "ai_settings()",
  "ai_switch(boolean)",
  "alert_counts()",
  "alert_review(uuid,boolean,text)",
  "alert_rule_save(text,jsonb)",
  "alert_rule_switch(text,boolean)",
  "alert_rules_page()",
  "alerts_page(text,integer,uuid)",
  "alerts_silence_today(uuid)",
  "alerts_silence_undo(uuid)",
  "approver_save(uuid,text,uuid)",
  "archive_page(integer)",
  "area_save(uuid,uuid,text)",
  "audit_download(text)",
  "audit_list(text,uuid,integer)",
  "auto_sign_out_save(integer,time without time zone)",
  "bell()",
  "bell_seen(timestamp with time zone)",
  "break_save(jsonb)",
  "budget_save(uuid,text,text)",
  "budgets_page(integer,text,integer)",
  "capture_list()",
  "capture_now(uuid)",
  "capture_remove(text,text)",
  "capture_save(text,text,integer,boolean,boolean,boolean)",
  "capture_switches()",
  "channel_switch(text,boolean)",
  "check_decide(uuid,text)",
  "check_limits_list()",
  "check_limits_save(text,uuid,integer,integer)",
  "checklist()",
  "checklist_item_add(uuid,uuid,text)",
  "checklist_item_remove(uuid)",
  "checklist_item_tick(uuid,boolean)",
  "checklist_tick(text)",
  "checks_page(date,text,integer,integer)",
  "client_archive(uuid,boolean)",
  "client_delete(uuid)",
  "client_save(uuid,jsonb,boolean)",
  "clients_page(integer,integer,integer)",
  "comment_add(uuid,uuid,text,uuid[])",
  "company_defaults()",
  "company_update(text,text,text)",
  "defaults_save(jsonb)",
  "deliveries_page(integer)",
  "dependency_add(uuid,uuid)",
  "dependency_remove(uuid,uuid)",
  "peripherals_log(text,integer)",
  "dispute_decide(uuid,boolean)",
  "dispute_open(uuid,text)",
  "email_people(text,uuid[])",
  "enrolment_code_renew()",
  "estimates_page(integer,integer)",
  "exchange_rate_save(text,text,date)",
  "expected_change(uuid,text,boolean)",
  "expected_save(uuid,text[])",
  "export_open(uuid)",
  "export_page()",
  "export_part_open(uuid,integer)",
  "export_size()",
  "export_start(uuid)",
  "field_remove(uuid)",
  "field_save(uuid,jsonb,boolean)",
  "fields_page()",
  "file_arrived(uuid)",
  "file_open(uuid)",
  "file_start(uuid,uuid,text,bigint,text)",
  "handover_cancel()",
  "handover_confirm(text)",
  "handover_now()",
  "idle_pause_save(text,uuid,text)",
  "import_choices()",
  "import_commit(uuid,text[])",
  "import_preview(uuid,text,jsonb)",
  "input_app_allow(uuid)",
  "input_app_disallow(uuid)",
  "insights_page(integer)",
  "invite_send(uuid,text)",
  "kept_for(text)",
  "leaders_list()",
  "live_end(uuid[])",
  "live_extend(uuid[])",
  "live_look(uuid[])",
  "live_offer(uuid,text)",
  "live_show(uuid,integer,boolean)",
  "live_sound_save(boolean)",
  "live_start(uuid[],boolean)",
  "live_wall(uuid,integer)",
  "location_deactivate(uuid)",
  "location_log(integer)",
  "location_save(uuid,text,text,text,text,text,text,text)",
  "lock_notice()",
  "log_switch_save(text,boolean)",
  "me()",
  "media_export(uuid,text,date,integer,boolean,text)",
  "media_link(text,uuid[])",
  "messages_page()",
  "my_alerts(integer)",
  "my_company()",
  "my_day()",
  "my_notifications()",
  "my_private_time()",
  "my_timer()",
  "my_two_factor()",
  "my_work(text,integer)",
  "network_log(integer,text,date,date,text)",
  "notices()",
  "notification_save(text,boolean)",
  "notifications_page()",
  "now_board(uuid,integer)",
  "org_chart()",
  "device_account_match(uuid,uuid)",
  "device_assign(uuid,text,text,uuid,uuid,text[],text,uuid[])",
  "device_choices()",
  "device_describe(uuid,text,text,text)",
  "device_history(text)",
  "device_is_same(uuid,boolean)",
  "device_key_cancel(uuid)",
  "device_logs(text)",
  "device_page(text,timestamp with time zone)",
  "devices_page(text,integer)",
  "people_day(date,text,integer)",
  "person_day(text,date)",
  "place_page(uuid,uuid,integer)",
  "places_list()",
  "places_menu()",
  "print_pages_of(uuid)",
  "prints_page(integer)",
  "profile_decides(uuid,uuid,text,uuid,uuid,boolean)",
  "profile_end(uuid,text)",
  "profile_preview(jsonb)",
  "profile_put(text,jsonb,text)",
  "profile_read(text)",
  "profile_request_answer(uuid,boolean,uuid,text)",
  "profile_requests_page()",
  "profile_used(text,jsonb)",
  "profiles_page()",
  "profiles_set_up(jsonb,text)",
  "profiles_unlisted(text,integer)",
  "profiles_upload(jsonb,text)",
  "project_archive(uuid,boolean)",
  "project_budget(text)",
  "project_delete(uuid)",
  "project_page(text)",
  "project_save(uuid,jsonb,boolean)",
  "projects_page(integer)",
  "push_allow(text,text,text,text)",
  "push_here(text)",
  "push_remove(text)",
  "rate_delete(uuid)",
  "rate_save(uuid,jsonb,boolean)",
  "rates_page(integer,integer)",
  "record_start(uuid,integer,integer)",
  "record_stop(uuid)",
  "recording_export(uuid)",
  "recording_open(uuid)",
  "recordings_list(integer)",
  "recurrence_save(uuid,jsonb,boolean)",
  "recurrence_stop(uuid)",
  "recurrences_page(integer)",
  "report_choices(text)",
  "report_downloaded(text,jsonb,text)",
  "report_make(uuid,text,jsonb)",
  "report_run(text,jsonb,integer,integer,date,date,timestamp with time zone)",
  "reports_page(date,integer,integer)",
  "role_ai_save(uuid,boolean)",
  "role_delete(uuid)",
  "role_duplicate(uuid,text)",
  "role_mode_save(uuid,text)",
  "role_rename(uuid,text)",
  "role_rights_save(uuid,text[],boolean)",
  "role_two_factor_counts()",
  "role_two_factor_save(uuid,text,boolean,boolean,integer,boolean,integer)",
  "roles_list()",
  "roles_to_give()",
  "rule_delete(uuid)",
  "rule_page(text)",
  "rule_preview(text,jsonb,jsonb)",
  "rule_save(uuid,jsonb)",
  "rule_toggle(uuid,boolean)",
  "rules_page()",
  "saved_view_remove(uuid)",
  "saved_view_save(uuid,jsonb)",
  "schedule_remove(uuid)",
  "schedule_save(uuid,text,text,text,jsonb)",
  "retention_effect(text,integer)",
  "retention_page()",
  "retention_set(text,integer,boolean)",
  "schedules_page()",
  "scope_preview(jsonb,boolean)",
  "scorecard_page(date,integer,integer)",
  "screen_text_of(text,uuid)",
  "screen_text_search(text,integer)",
  "screenshot_blur(uuid,text)",
  "search_all(text)",
  "seats_request(uuid,integer,integer,integer)",
  "second_step_skip()",
  "self_report_save(text,text,text,date)",
  "session_check()",
  "session_end()",
  "session_start(text,text,text,text,text)",
  "sessions_end_mine()",
  "sessions_end_others(uuid[])",
  "sessions_list(boolean,text)",
  "shift_remove(uuid)",
  "shift_save(uuid,uuid,text,text,text,integer)",
  "shifts_page()",
  "shots_day(text,date,integer)",
  "sign_in_log(integer)",
  "skill_remove(uuid)",
  "skill_save(uuid,text,boolean)",
  "starts_at()",
  "starts_in_work()",
  "subscription()",
  "summary_day(date,uuid,integer)",
  "support_access_close()",
  "support_access_open()",
  "support_ask()",
  "target_save(jsonb)",
  "targets_page(integer,integer)",
  "task_archive(uuid,boolean)",
  "task_favourite(uuid,boolean)",
  "task_feedback(uuid,integer)",
  "task_move(uuid,text)",
  "task_page(text)",
  "task_save(uuid,jsonb,boolean)",
  "task_type_remove(uuid)",
  "task_type_save(uuid,text,boolean)",
  "task_watch(uuid,boolean)",
  "tasks_page(text,uuid,uuid,integer,integer,boolean)",
  "tasks_to_tag(uuid)",
  "team_save(uuid,text,text,uuid)",
  "teams_list()",
  "template_apply(uuid,uuid,jsonb)",
  "template_from_project(uuid,uuid,text)",
  "template_message_reset(text)",
  "template_message_save(text,jsonb,jsonb)",
  "template_remove(uuid)",
  "template_save(uuid,jsonb,boolean)",
  "templates_page(boolean)",
  "terms_save(jsonb)",
  "timer_edit(uuid,integer,text)",
  "timer_pause(uuid)",
  "timer_resume(uuid)",
  "timer_seen(uuid)",
  "timer_start(uuid)",
  "timer_stop(uuid)",
  "timesheet_day_save(date,integer,text)",
  "timesheet_decide(uuid[],boolean,text)",
  "timesheet_page(date,uuid)",
  "timesheet_submit(date)",
  "timesheets_page(date,integer,integer)",
  "two_factor_off()",
  "two_factor_reset(uuid)",
  "typing_period(date,date,integer)",
  "uninstall_approve(uuid,text)",
  "uninstall_list(integer)",
  "uninstall_new_code(uuid,text)",
  "untagged_confirm(uuid,timestamp with time zone,timestamp with time zone,uuid)",
  "untagged_page(date,integer,integer)",
  "user_create(jsonb,text)",
  "user_deactivate(uuid)",
  "user_details(uuid)",
  "user_email_finish(uuid,text)",
  "user_email_start(uuid,text,text)",
  "user_new_password(uuid)",
  "user_reactivate(uuid,uuid)",
  "user_update(uuid,jsonb,text)",
  "username_change(text)",
  "username_free(text,text)",
  "users_list()",
  "work_choices()",
  "work_home()",
  "work_menu()",
  "work_push_save(boolean)",
  "wrong_password_email_save(boolean)",
];

/** Tables that everyone in the company may read, whatever their role and scope. Each one needs a reason here. */
const openToTheCompany = [
  // Every screen says these words.
  "terminology",
];

/** Schemas that Supabase looks after. Every other schema is ours, so the rules cover it. */
const supabaseSchemas = [
  "_realtime",
  "auth",
  "extensions",
  "graphql",
  "graphql_public",
  "information_schema",
  "pgbouncer",
  "realtime",
  "storage",
  "supabase_functions",
  "supabase_migrations",
  "vault",
];

/** Every way in which a table or function in the database breaks the rules in 04-architecture.md section 5. */
export async function brokenRules(query: Query): Promise<string[]> {
  const found = await query<{ problem: string }>(
    `
    with ours as (
      select oid, nspname as name from pg_namespace where nspname <> all ($5) and nspname !~ '^pg_'
    ),
    our_functions as (
      select p.oid, p.oid::regprocedure::text as name, p.prosecdef, p.proconfig
      from pg_proc p join ours on ours.oid = p.pronamespace
    ),
    customer_tables as (
      select c.oid, c.relname as name, c.relrowsecurity as locked,
             case when c.relname = 'entities' then 'id' else 'entity_id' end as customer_column
      from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and c.relname <> all ($1)
    ),
    every_table as (
      select c.oid, c.relname as name, c.relrowsecurity as locked, c.relkind
      from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
    ),
    rules as (
      select p.*, coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '') as words
      from pg_policies p where p.schemaname = 'public'
    )
    select name || ': row security is off' as problem from every_table where relkind in ('r', 'p') and not locked
    union all
    select name || ': views are not allowed, because they skip row security' from every_table where relkind in ('v', 'm', 'f')
    union all
    select t.name || ': no required ' || t.customer_column || ' column' from customer_tables t
      where not exists (select from pg_attribute a
        where a.attrelid = t.oid and a.attname = t.customer_column and a.attnotnull and not a.attisdropped)
    union all
    select t.name || ': no index that starts with ' || t.customer_column from customer_tables t
      where not exists (select from pg_index i join pg_attribute a on a.attrelid = t.oid and a.attnum = i.indkey[0]
        where i.indrelid = t.oid and a.attname = t.customer_column)
    union all
    select t.name || ': needs one read rule, has ' || count(r.policyname) from customer_tables t
      left join rules r on r.tablename = t.name and r.cmd = 'SELECT' and r.permissive = 'PERMISSIVE'
        and r.roles = '{authenticated}'
      group by t.name having count(r.policyname) <> 1
    union all
    select t.name || ': the read rule does not check the customer first' from customer_tables t
      join rules r on r.tablename = t.name and r.cmd = 'SELECT'
      where r.qual not like '((' || t.customer_column || ' = ( SELECT app.my_entity_id() AS my_entity_id)) AND %'
        and r.qual <> '(' || t.customer_column || ' = ( SELECT app.my_entity_id() AS my_entity_id))'
    union all
    select t.name || ': the read rule checks neither a role nor a scope' from customer_tables t
      join rules r on r.tablename = t.name and r.cmd = 'SELECT'
      where t.name <> all ($4) and r.qual !~ 'app\\.(can|my_user_id|my_\\w+_ids)\\('
    union all
    select tablename || ': the rule "' || policyname || '" lets people write directly' from rules where cmd <> 'SELECT'
    union all
    select tablename || ': the rule "' || policyname || '" runs a function for every row' from rules
      where regexp_count(words, '(app|auth)\\.\\w+\\(') > regexp_count(words, 'SELECT (app|auth)\\.\\w+\\(')
    union all
    select tablename || ': the rule "' || policyname || '" names the unknown right ' || named[1] from rules,
      regexp_matches(words, 'app\\.can\\(''([^'']+)''', 'g') named
      where named[1] not in (select key from app.permissions)
    union all
    select t.name || ': ' || g.role || ' may ' || g.may from every_table t,
      (values ('anon', 'select'), ('anon', 'insert'), ('anon', 'update'), ('anon', 'delete'), ('anon', 'truncate'),
        ('authenticated', 'insert'), ('authenticated', 'update'), ('authenticated', 'delete'),
        ('authenticated', 'truncate'), ('authenticated', 'references'), ('authenticated', 'trigger')) g (role, may)
      where has_table_privilege(g.role, t.oid, g.may)
        or (g.may in ('select', 'insert', 'update') and has_any_column_privilege(g.role, t.oid, g.may))
    union all
    select name || ': a product-wide table that signed-in people can read' from every_table
      where name = any ($1) and has_any_column_privilege('authenticated', oid, 'select')
    union all
    select c.conrelid::regclass || ': ' || c.conname || ' could point at another customer' from pg_constraint c
      where c.contype = 'f' and c.connamespace = 'public'::regnamespace
        and exists (select from customer_tables t where t.oid = c.confrelid and t.name <> 'entities')
        and not exists (
          select from unnest(c.conkey, c.confkey) as pair (here, there)
          join pg_attribute a on a.attrelid = c.conrelid and a.attnum = pair.here
          join pg_attribute b on b.attrelid = c.confrelid and b.attnum = pair.there
          where a.attname = 'entity_id' and b.attname = 'entity_id')
    union all
    select c.conrelid::regclass || ': ' || c.conname || ' has no index' from pg_constraint c
      where c.contype = 'f' and c.connamespace = 'public'::regnamespace
        and not exists (select from pg_index i where i.indrelid = c.conrelid
          and (i.indkey::int2[])[0:cardinality(c.conkey) - 1] @> c.conkey)
    union all
    select c.oid::regclass || ': only tables in the public schema may be opened to people' from pg_class c
      join ours on ours.oid = c.relnamespace, unnest(array['anon', 'authenticated']) role
      where ours.name <> 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')
        and (has_table_privilege(role, c.oid, 'select, insert, update, delete, truncate')
          or has_any_column_privilege(role, c.oid, 'select, insert, update'))
    union all
    select name || ': runs with full rights but no fixed search path' from our_functions
      where prosecdef and not coalesce(proconfig @> array['search_path=""'], false)
    union all
    select name || ': visitors can run it' from our_functions
      where has_function_privilege('anon', oid, 'execute') and name <> all ($2)
    union all
    select name || ': signed-in people can run it' from our_functions
      where has_function_privilege('authenticated', oid, 'execute') and name <> all ($2) and name <> all ($3)
    union all
    select c.oid::regclass || ': the server key can reach it directly' from pg_class c join ours on ours.oid = c.relnamespace
      where c.relkind in ('r', 'p', 'v', 'm', 'f')
        and has_table_privilege('service_role', c.oid, 'select, insert, update, delete, truncate')
    `,
    [productWide, openToVisitors, openToSignedIn, openToTheCompany, supabaseSchemas],
  );
  return found.map((row) => row.problem).sort();
}

export async function customerTables(query: Query) {
  const rows = await query<{ name: string }>(
    `select relname as name from pg_class
     where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and relname <> all ($1) order by 1`,
    [productWide],
  );
  return rows.map((row) => row.name);
}
