-- M26: Clients (S34), Rates and Currencies (S62) and Budgets (S35).
--
-- Every amount is a numeric, never a float, so money is stored and added exactly. A price is worked out each time from
-- the rate that held on the day of the work, so an old hour keeps its old price.

alter table app.counters drop constraint counters_kind_check;
alter table app.counters add constraint counters_kind_check
  check (kind in ('pc', 'seat_request', 'project', 'task', 'recording', 'uninstall', 'template', 'client'));
insert into app.counters (entity_id, kind, last)
  select c.entity_id, 'client', max(substr(c.code, 4)::int) from public.clients c group by c.entity_id;

alter table public.alerts drop constraint alerts_type_check;
alter table public.alerts add constraint alerts_type_check
  check (type in ('tamper', 'unmatched_account', 'seat_waiting', 'uninstall', 'over_break', 'over_estimate', 'failed_signins', 'over_private', 'over_budget'));

create table public.rates (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  level text not null check (level in ('person', 'role', 'project', 'client')),
  person_id uuid,
  job_title text check (job_title = trim(job_title) and char_length(job_title) between 1 and 120),
  project_id uuid,
  client_id uuid,
  amount numeric(12, 2) not null check (amount >= 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  starts_on date not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((level = 'person') = (person_id is not null)),
  check ((level = 'role') = (job_title is not null)),
  check ((level = 'project') = (project_id is not null)),
  check ((level = 'client') = (client_id is not null)),
  unique (entity_id, id),
  foreign key (entity_id, person_id) references public.users (entity_id, id),
  foreign key (entity_id, project_id) references public.projects (entity_id, id),
  foreign key (entity_id, client_id) references public.clients (entity_id, id),
  foreign key (entity_id, created_by) references public.users (entity_id, id)
);
comment on column public.rates.job_title is 'A role on the work, such as Accountant: the designation in User Master, not the role that decides rights.';
comment on column public.rates.amount is 'For one hour.';
create unique index rates_person on public.rates (entity_id, person_id, starts_on) where level = 'person';
create unique index rates_role on public.rates (entity_id, lower(job_title), starts_on) where level = 'role';
create unique index rates_project on public.rates (entity_id, project_id, starts_on) where level = 'project';
create unique index rates_client on public.rates (entity_id, client_id, starts_on) where level = 'client';
create index rates_created_by on public.rates (entity_id, created_by);
create trigger touch before update on public.rates for each row execute function app.touch();

create table public.exchange_rates (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  per_unit numeric(16, 6) not null check (per_unit > 0),
  starts_on date not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_id, id),
  unique (entity_id, currency, starts_on),
  foreign key (entity_id, created_by) references public.users (entity_id, id)
);
comment on column public.exchange_rates.per_unit is 'What one unit costs in the company''s own currency, typed by hand. Older ones stay.';
create index exchange_rates_created_by on public.exchange_rates (entity_id, created_by);
create trigger touch before update on public.exchange_rates for each row execute function app.touch();

create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  project_id uuid not null,
  place int not null check (place > 0),
  minutes int check (minutes between 1 and 6000000),
  amount numeric(14, 2) check (amount > 0),
  told_at timestamptz,
  hours_told_at timestamptz,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_id, id),
  unique (entity_id, project_id, place),
  foreign key (entity_id, project_id) references public.projects (entity_id, id),
  foreign key (entity_id, created_by) references public.users (entity_id, id)
);
comment on table public.budgets is 'Each change is a new row, and the last one counts. One without hours and money says that the budget was taken away.';
comment on column public.budgets.amount is 'In the company''s own currency.';
comment on column public.budgets.told_at is 'When those who read rates heard that it is used up, by hours or by money. Once for each budget.';
comment on column public.budgets.hours_told_at is 'When the others heard that its hours are used up.';
create index budgets_created_by on public.budgets (entity_id, created_by);
create trigger touch before update on public.budgets for each row execute function app.touch();

--------------------------------------------------------------------------------------------------------- who reads what

-- The projects whose budget someone may read: every one for Super Admins and Admins, their team's for the others. Having a
-- task in a project isn't enough.
create function app.budget_project_ids(me public.users) returns uuid[]
language plpgsql stable set search_path = '' as $$
begin
  if (app.work_person(me.id)).id is null or not app.role_may(app.role_of(me.id), 'budgets.view') then
    return '{}';
  elsif (app.role_of(me.id)).base in ('super_admin', 'admin') then
    return array(select p.id from public.projects p where p.entity_id = me.entity_id);
  end if;
  return app.team_project_ids(me);
end $$;
create function app.my_budget_project_ids() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce((select app.budget_project_ids(u) from public.users u where u.id = app.my_user_id()), '{}');
$$;
revoke execute on function app.my_budget_project_ids() from public;
grant execute on function app.my_budget_project_ids() to authenticated;

alter table public.rates enable row level security;
alter table public.exchange_rates enable row level security;
alter table public.budgets enable row level security;
create policy rates_read on public.rates for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('clients.view')));
create policy exchange_rates_read on public.exchange_rates for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('clients.view')));
create policy budgets_read on public.budgets for select to authenticated
  using (entity_id = (select app.my_entity_id()) and project_id = any ((select app.my_budget_project_ids())::uuid[]));
grant select on public.rates, public.exchange_rates to authenticated;
-- Without when people were told: that would say when the money was used up.
grant select (id, entity_id, project_id, place, minutes, amount, created_by, created_at) on public.budgets to authenticated;

---------------------------------------------------------------------------------------------------------------- clients (S34)

create function app.client_details(client public.clients) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('name', client.name, 'country', client.country, 'currency', client.currency,
    'terms', client.payment_terms, 'tax_id', client.tax_id, 'contact_name', client.contact_name, 'phone', client.phone);
$$;

create function app.typed_currency(box text, typed text) returns text
language plpgsql immutable set search_path = '' as $$
begin
  perform app.need(typed ~ '^[A-Z]{3}$', box);
  return typed;
end $$;

-- A number as someone types it. More decimals than are kept are refused, so that nothing is rounded without a word.
create function app.typed_number(box text, typed text, decimals int, biggest numeric) returns numeric
language plpgsql immutable set search_path = '' as $$
declare
  answer numeric;
begin
  if coalesce(trim(typed), '') = '' then
    return null;
  end if;
  perform app.need(trim(typed) ~ '^[0-9]{1,15}(\.[0-9]{1,10})?$', box);
  answer := trim(typed)::numeric;
  perform app.need(answer = round(answer, decimals) and answer <= biggest, box);
  return answer;
end $$;

-- Someone who may open Clients and Rates, or change them. Rates is a page of Settings, so it needs no Work login.
create function app.need_billing(permission text) returns public.users
language plpgsql stable set search_path = '' as $$
declare
  me public.users;
begin
  select u.* into me from public.users u where u.id = app.my_user_id();
  if me.id is null then
    raise exception 'forbidden';
  elsif not app.can(permission) then
    raise exception 'not_yours';
  end if;
  return me;
end $$;

create function public.clients_page(page int default 1, archived_page int default 1, per_page int default 50) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_billing('clients.view');
begin
  perform app.need(per_page between 1 and 200, 'per_page');
  return (
    with listed as (
      select c as client, c.archived_at is not null as is_archived,
        row_number() over (partition by c.archived_at is not null order by char_length(c.code), c.code) as place
      from public.clients c where c.entity_id = me.entity_id
    ),
    lines as (
      select l.is_archived, l.place, app.client_details(l.client) || jsonb_build_object('id', (l.client).id, 'code', (l.client).code,
        'projects', (select count(*) from public.projects p where p.entity_id = me.entity_id and p.client_id = (l.client).id)) as line
      from listed l
      where (l.place - 1) / per_page = greatest(case when l.is_archived then archived_page else page end, 1) - 1
    )
    select jsonb_build_object('may_edit', app.can('clients.manage'),
      'found', (select count(*) from listed l where not l.is_archived),
      'archived_found', (select count(*) from listed l where l.is_archived),
      'clients', coalesce(jsonb_agg(l.line order by l.place) filter (where not l.is_archived), '[]'),
      'archived', coalesce(jsonb_agg(l.line order by l.place) filter (where l.is_archived), '[]'),
      'currency', (select e.currency from public.entities e where e.id = me.entity_id),
      'country', (select e.country from public.entities e where e.id = me.entity_id))
    from lines l);
end $$;

-- A client of the caller's company, held until the change is made.
create function app.client_to_change(me public.users, client uuid) returns public.clients
language plpgsql volatile set search_path = '' as $$
declare
  answer public.clients;
begin
  select c.* into answer from public.clients c where c.id = client and c.entity_id = me.entity_id for update;
  if answer.id is null then
    raise exception 'not_found';
  end if;
  return answer;
end $$;

create function public.client_save(client_id uuid, typed jsonb, is_new boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_billing('clients.manage');
  was public.clients;
  now_is public.clients;
begin
  if is_new then
    -- The same form sent twice adds one client.
    perform pg_advisory_xact_lock(hashtextextended('client ' || client_save.client_id, 0));
    if exists (select from public.clients c where c.id = client_save.client_id and c.entity_id = me.entity_id) then
      return;
    end if;
    now_is.id := client_save.client_id;
    now_is.entity_id := me.entity_id;
  else
    was := app.client_to_change(me, client_save.client_id);
    now_is := was;
  end if;
  if is_new or typed ? 'name' then
    now_is.name := app.typed('name', typed ->> 'name', 2, 120);
  end if;
  if is_new or typed ? 'currency' then
    now_is.currency := app.typed_currency('currency', typed ->> 'currency');
  end if;
  if typed ? 'country' then
    now_is.country := app.typed('country', typed ->> 'country', 0, 80);
  end if;
  if typed ? 'terms' then
    now_is.payment_terms := nullif(typed ->> 'terms', '');
    perform app.need(now_is.payment_terms is null or now_is.payment_terms is not distinct from was.payment_terms
      or now_is.payment_terms in ('Advance', '15 days', '30 days', '45 days', '60 days'), 'terms');
  end if;
  if typed ? 'tax_id' then
    now_is.tax_id := app.typed('tax_id', typed ->> 'tax_id', 0, 60);
  end if;
  if typed ? 'contact_name' then
    now_is.contact_name := app.typed('contact_name', typed ->> 'contact_name', 0, 120);
  end if;
  if typed ? 'phone' then
    now_is.phone := app.typed('phone', typed ->> 'phone', 0, 30);
  end if;
  if is_new then
    now_is.code := 'CL-' || app.padded(app.next_number(me.entity_id, 'client'), 2);
    insert into public.clients (id, entity_id, code, name, country, currency, payment_terms, tax_id, contact_name, phone)
      values (now_is.id, now_is.entity_id, now_is.code, now_is.name, now_is.country, now_is.currency, now_is.payment_terms,
        now_is.tax_id, now_is.contact_name, now_is.phone);
  elsif app.client_details(now_is) = app.client_details(was) then
    return;
  else
    update public.clients c set name = now_is.name, country = now_is.country, currency = now_is.currency,
      payment_terms = now_is.payment_terms, tax_id = now_is.tax_id, contact_name = now_is.contact_name, phone = now_is.phone
      where c.id = now_is.id;
  end if;
  perform app.write_audit(me.entity_id, me.id, case when is_new then 'Client added' else 'Client changed' end, 'client', now_is.id,
    case when not is_new then app.client_details(was) end, app.client_details(now_is), now_is.code || ' ' || now_is.name);
end $$;

-- An archived client leaves the lists to pick from, and stays on its projects.
create function public.client_archive(client_id uuid, archived boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_billing('clients.manage');
  client constant public.clients := app.client_to_change(me, client_archive.client_id);
begin
  if (client.archived_at is not null) = archived then
    return;
  end if;
  update public.clients c set archived_at = case when archived then now() end where c.id = client.id;
  perform app.write_audit(me.entity_id, me.id, case when archived then 'Client archived' else 'Client restored' end, 'client',
    client.id, null, null, client.code || ' ' || client.name);
end $$;

create function public.client_delete(client_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_billing('clients.manage');
  -- A project that gets this client meanwhile waits for this row.
  client constant public.clients := app.client_to_change(me, client_delete.client_id);
begin
  if exists (select from public.projects p where p.entity_id = me.entity_id and p.client_id = client.id) then
    raise exception 'has_projects';
  end if;
  delete from public.rates r where r.entity_id = me.entity_id and r.client_id = client.id;
  delete from public.clients c where c.id = client.id;
  perform app.write_audit(me.entity_id, me.id, 'Client deleted', 'client', client.id, app.client_details(client), null,
    client.code || ' ' || client.name);
end $$;

------------------------------------------------------------------------------------------------- rates and currencies (S62)

create function app.rate_target(rate public.rates) returns text
language sql stable set search_path = '' as $$
  select case rate.level
    when 'person' then (select app.full_name(u) from public.users u where u.id = rate.person_id)
    when 'role' then rate.job_title
    when 'project' then (select p.code || ' ' || p.name from public.projects p where p.id = rate.project_id)
    else (select c.name from public.clients c where c.id = rate.client_id) end;
$$;
create function app.rate_details(rate public.rates) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('level', rate.level, 'for', app.rate_target(rate), 'amount', rate.amount, 'currency', rate.currency,
    'starts_on', rate.starts_on);
$$;

create function public.rates_page(page int default 1, per_page int default 50) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_billing('clients.view');
  edits constant boolean := app.can('clients.manage');
begin
  perform app.need(per_page between 1 and 200, 'per_page');
  return jsonb_build_object('may_edit', edits, 'today', app.my_day(me),
    'currency', (select e.currency from public.entities e where e.id = me.entity_id),
    'found', (select count(*) from public.rates r where r.entity_id = me.entity_id),
    'rates', (
      select coalesce(jsonb_agg(app.rate_details(l.rate) || jsonb_build_object('id', (l.rate).id) order by l.place), '[]') from (
        select r as rate, row_number() over (order by array_position(array['client', 'project', 'role', 'person'], r.level),
          lower(app.rate_target(r)), coalesce(r.person_id, r.project_id, r.client_id), r.starts_on desc) as place
        from public.rates r where r.entity_id = me.entity_id) l
      where l.place > (greatest(page, 1) - 1) * per_page and l.place <= greatest(page, 1) * per_page),
    -- The newest first. The ones before it are its history.
    'currencies', (
      select coalesce(jsonb_agg(jsonb_build_object('currency', x.currency, 'history', x.history) order by x.currency), '[]') from (
        select e.currency, jsonb_agg(jsonb_build_object('per_unit', e.per_unit, 'starts_on', e.starts_on) order by e.starts_on desc) as history
        from public.exchange_rates e where e.entity_id = me.entity_id group by e.currency) x),
    'choices', case when edits then jsonb_build_object(
      'person', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', app.full_name(u)) order by app.full_name(u), u.id), '[]')
        from public.users u where u.entity_id = me.entity_id and u.status <> 'deactivated' and (app.work_person(u.id)).id is not null),
      'role', (select coalesce(jsonb_agg(jsonb_build_object('id', t.title, 'name', t.title) order by lower(t.title)), '[]')
        from (select min(trim(u.title)) as title from public.users u
          where u.entity_id = me.entity_id and u.status <> 'deactivated' and trim(u.title) <> '' group by lower(trim(u.title))) t),
      'project', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.code || ' ' || p.name) order by app.code_order(p.code) collate "C"), '[]')
        from public.projects p where p.entity_id = me.entity_id and p.archived_at is null),
      'client', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by lower(c.name), c.id), '[]')
        from public.clients c where c.entity_id = me.entity_id and c.archived_at is null)) end);
end $$;

-- Adds a rate, or puts right what was typed for one. A rate that changes is a new one with its own first day.
create function public.rate_save(rate_id uuid, typed jsonb, is_new boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_billing('clients.manage');
  was public.rates;
  now_is public.rates;
  target constant text := nullif(trim(typed ->> 'target'), '');
begin
  if is_new then
    perform pg_advisory_xact_lock(hashtextextended('rate ' || rate_save.rate_id, 0));
    if exists (select from public.rates r where r.id = rate_save.rate_id and r.entity_id = me.entity_id) then
      return;
    end if;
    now_is.id := rate_save.rate_id;
    now_is.entity_id := me.entity_id;
    now_is.level := typed ->> 'level';
    now_is.created_by := me.id;
    perform app.need(now_is.level in ('person', 'role', 'project', 'client'), 'level');
    perform app.need(target is not null, 'target');
    case now_is.level
      when 'role' then
        select min(trim(u.title)) into now_is.job_title from public.users u
          where u.entity_id = me.entity_id and lower(trim(u.title)) = lower(target);
      when 'person' then
        select u.id into now_is.person_id from public.users u
          where u.entity_id = me.entity_id and u.id = app.typed_id('target', target) and u.status <> 'deactivated';
      when 'project' then
        select p.id into now_is.project_id from public.projects p
          where p.entity_id = me.entity_id and p.id = app.typed_id('target', target) for key share;
      else
        select c.id into now_is.client_id from public.clients c
          where c.entity_id = me.entity_id and c.id = app.typed_id('target', target) for key share;
    end case;
    perform app.need(coalesce(now_is.job_title, now_is.person_id::text, now_is.project_id::text, now_is.client_id::text) is not null,
      'target');
  else
    select r.* into was from public.rates r where r.id = rate_save.rate_id and r.entity_id = me.entity_id for no key update;
    if was.id is null then
      raise exception 'not_found';
    end if;
    now_is := was;
  end if;
  now_is.amount := app.typed_number('amount', typed ->> 'amount', 2, 9999999999);
  perform app.need(now_is.amount is not null, 'amount');
  now_is.currency := app.typed_currency('currency', typed ->> 'currency');
  now_is.starts_on := app.typed_date('starts_on', typed ->> 'starts_on');
  perform app.need(now_is.starts_on is not null, 'starts_on');
  begin
    if is_new then
      insert into public.rates (id, entity_id, level, person_id, job_title, project_id, client_id, amount, currency, starts_on, created_by)
        values (now_is.id, now_is.entity_id, now_is.level, now_is.person_id, now_is.job_title, now_is.project_id,
          now_is.client_id, now_is.amount, now_is.currency, now_is.starts_on, now_is.created_by);
    elsif app.rate_details(now_is) = app.rate_details(was) then
      return;
    else
      update public.rates r set amount = now_is.amount, currency = now_is.currency, starts_on = now_is.starts_on where r.id = was.id;
    end if;
  exception when unique_violation then
    raise exception 'duplicate: starts_on';
  end;
  perform app.write_audit(me.entity_id, me.id, case when is_new then 'Rate added' else 'Rate changed' end, 'rate', now_is.id,
    case when not is_new then app.rate_details(was) end, app.rate_details(now_is), app.rate_target(now_is));
end $$;

create function public.rate_delete(rate_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_billing('clients.manage');
  rate public.rates;
begin
  select r.* into rate from public.rates r where r.id = rate_delete.rate_id and r.entity_id = me.entity_id for update;
  if rate.id is null then
    raise exception 'not_found';
  end if;
  delete from public.rates r where r.id = rate.id;
  perform app.write_audit(me.entity_id, me.id, 'Rate deleted', 'rate', rate.id, app.rate_details(rate), null, app.rate_target(rate));
end $$;

-- A new exchange rate from a day on. The older ones stay. The same day again puts right what was typed for it.
create function public.exchange_rate_save(currency text, per_unit text, starts_on date) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_billing('clients.manage');
  own constant text := (select e.currency from public.entities e where e.id = me.entity_id);
  code constant text := app.typed_currency('currency', exchange_rate_save.currency);
  costs constant numeric := app.typed_number('per_unit', exchange_rate_save.per_unit, 6, 9999999999);
  was public.exchange_rates;
  now_is public.exchange_rates;
begin
  perform app.need(code <> own, 'currency');
  perform app.need(costs > 0, 'per_unit');
  perform app.need(exchange_rate_save.starts_on between '2000-01-01' and app.my_day(me), 'starts_on');
  perform pg_advisory_xact_lock(hashtextextended('exchange rates ' || me.entity_id, 0));
  select x.* into was from public.exchange_rates x
    where x.entity_id = me.entity_id and x.currency = code and x.starts_on = exchange_rate_save.starts_on;
  if was.per_unit = costs then
    return;
  end if;
  insert into public.exchange_rates as x (entity_id, currency, per_unit, starts_on, created_by)
    values (me.entity_id, code, costs, exchange_rate_save.starts_on, me.id)
    on conflict on constraint exchange_rates_entity_id_currency_starts_on_key do update set per_unit = excluded.per_unit
    returning * into now_is;
  perform app.write_audit(me.entity_id, me.id, 'Exchange rate set', 'exchange_rate', now_is.id,
    case when was.id is not null then jsonb_build_object('per_unit', was.per_unit) end,
    jsonb_build_object('per_unit', now_is.per_unit), code || ' from ' || now_is.starts_on);
end $$;

----------------------------------------------------------------------------------------------------------------- budgets (S35)

-- What each project took: its tracked time, and what that costs in the company's own currency. An hour has the price of the
-- most specific rate that held on the day its timer started: person, role, project, client (04-architecture.md section 22).
-- `unpriced` are the minutes for which no rate, or no exchange rate, held that day.
create function app.used_by(customer uuid, projects uuid[]) returns table (project_id uuid, minutes numeric, amount numeric, unpriced numeric)
language sql stable set search_path = '' as $$
  with own as (select e.currency from public.entities e where e.id = customer),
  entries as materialized (
    select t.project_id, e.person_id, e.id, e.started_at from public.timer_entries e
    join public.tasks t on t.entity_id = e.entity_id and t.id = e.task_id
    where e.entity_id = customer and t.project_id = any (projects)
  ),
  people as materialized (
    select u.id, lower(trim(u.title)) as job_title, coalesce(app.zone_of(u.id, null), 'Asia/Kolkata') as zone
    from public.users u where u.entity_id = customer and u.id in (select e.person_id from entries e)
  ),
  days as materialized (
    select e.project_id, e.person_id, w.job_title, (e.started_at at time zone w.zone)::date as day,
      sum(greatest(0, extract(epoch from coalesce(s.to_at, app.clock()) - s.from_at))) as seconds
    from entries e join people w on w.id = e.person_id
    join public.timer_segments s on s.entity_id = customer and s.timer_entry_id = e.id and s.kind = 'work'
    group by 1, 2, 3, 4
  ),
  -- Each rate holds until the next one for the same person, role, project or client. So a day finds at most one of each.
  spans as materialized (
    select r.*, lower(r.job_title) as role_title, lead(r.starts_on, 1, 'infinity') over (
      partition by r.person_id, lower(r.job_title), r.project_id, r.client_id order by r.starts_on) as until
    from public.rates r where r.entity_id = customer
  ),
  exchanges as materialized (
    select x.currency, x.per_unit, x.starts_on, lead(x.starts_on, 1, 'infinity') over (partition by x.currency order by x.starts_on) as until
    from public.exchange_rates x where x.entity_id = customer
  ),
  rated as (
    select d.project_id, d.day, d.seconds,
      case when a.id is not null then a.amount when b.id is not null then b.amount when c.id is not null then c.amount else e.amount end as rate,
      case when a.id is not null then a.currency when b.id is not null then b.currency when c.id is not null then c.currency
        else e.currency end as currency
    from days d join public.projects p on p.id = d.project_id
    left join spans a on a.person_id = d.person_id and d.day >= a.starts_on and d.day < a.until
    left join spans b on b.role_title = d.job_title and d.day >= b.starts_on and d.day < b.until
    left join spans c on c.project_id = d.project_id and d.day >= c.starts_on and d.day < c.until
    left join spans e on e.client_id = p.client_id and d.day >= e.starts_on and d.day < e.until
  ),
  priced as (
    select r.project_id, r.seconds,
      r.seconds * r.rate * case when r.currency = (select currency from own) then 1 else x.per_unit end as cost
    from rated r left join exchanges x on x.currency = r.currency and r.day >= x.starts_on and r.day < x.until
  )
  select p.id, coalesce(sum(c.seconds), 0) / 60, round(coalesce(sum(c.cost), 0) / 3600, 2),
    coalesce(sum(c.seconds) filter (where c.cost is null), 0) / 60
  from unnest(projects) p (id) left join priced c on c.project_id = p.id group by p.id;
$$;

-- The budget that counts now. Nothing for a project without one.
create function app.budget_now(customer uuid, project uuid) returns public.budgets
language sql stable set search_path = '' as $$
  select b.* from (select b.* from public.budgets b where b.entity_id = customer and b.project_id = project
    order by b.place desc limit 1) b where b.minutes is not null or b.amount is not null;
$$;

create function app.is_over(budget public.budgets, minutes numeric, amount numeric) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(minutes >= budget.minutes, false) or coalesce(amount >= budget.amount, false);
$$;

-- A budget as its readers see it. Whoever may not read rates hears nothing of the money used, not even that it is used up:
-- they could change the time on a timer until that moment, and the hours would give away what an hour costs.
create function app.budget_line(budget public.budgets, minutes numeric, amount numeric, unpriced numeric, knows_rates boolean)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('used_min', round(minutes), 'budget_min', budget.minutes, 'budget_amount', budget.amount,
      'is_over', app.is_over(budget, minutes, case when knows_rates then amount end))
    || case when knows_rates then jsonb_build_object('used_amount', amount, 'unpriced_min', round(unpriced)) else '{}' end;
$$;

create function public.project_budget(code text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  readable constant uuid[] := app.budget_project_ids(me);
  project public.projects;
  budget public.budgets;
begin
  select p.* into project from public.projects p
    where p.entity_id = me.entity_id and p.code = upper(project_budget.code) and p.id = any (readable);
  if project.id is null then
    return null;
  end if;
  budget := app.budget_now(me.entity_id, project.id);
  return jsonb_build_object('currency', (select e.currency from public.entities e where e.id = me.entity_id),
    'may_edit', app.can('budgets.manage') and project.archived_at is null)
    || coalesce((select jsonb_build_object('budget', app.budget_line(budget, u.minutes, u.amount, u.unpriced, app.can('clients.view')))
      from app.used_by(me.entity_id, array[project.id]) u where budget.id is not null), '{}');
end $$;

-- Every change is kept. Without hours and money the budget is taken away.
create function public.budget_save(project_id uuid, hours text, amount text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  typed_hours constant numeric := app.typed_number('hours', hours, 2, 100000);
  typed_amount constant numeric := app.typed_number('amount', amount, 2, 999999999999);
  project public.projects;
  last_one public.budgets;
  was public.budgets;
  now_is public.budgets;
begin
  select p.* into project from public.projects p where p.id = budget_save.project_id and p.entity_id = me.entity_id
    and p.id in (select app.project_ids_seen_by(me.id)) for no key update;
  if project.id is null then
    raise exception 'not_found';
  elsif not app.can('budgets.manage') or not project.id = any (app.budget_project_ids(me)) then
    raise exception 'not_yours';
  elsif project.archived_at is not null then
    raise exception 'not_open';
  end if;
  perform app.need(typed_hours is null or typed_hours * 60 >= 1, 'hours');
  perform app.need(typed_amount is null or typed_amount > 0, 'amount');
  was := app.budget_now(me.entity_id, project.id);
  if was.minutes is not distinct from round(typed_hours * 60)::int and was.amount is not distinct from typed_amount then
    return;
  end if;
  insert into public.budgets (entity_id, project_id, place, minutes, amount, created_by)
    values (me.entity_id, project.id, 1 + coalesce((select max(b.place) from public.budgets b
      where b.entity_id = me.entity_id and b.project_id = project.id), 0), round(typed_hours * 60)::int, typed_amount, me.id)
    returning * into now_is;
  perform app.write_audit(me.entity_id, me.id, case when now_is.minutes is null and now_is.amount is null then 'Budget removed'
      else 'Budget set' end, 'project', project.id,
    case when was.id is not null then jsonb_build_object('minutes', was.minutes, 'amount', was.amount) end,
    jsonb_build_object('minutes', now_is.minutes, 'amount', now_is.amount), project.code || ' ' || project.name);
end $$;

-- The projects with a budget, and the hours of one of them by week. Without `chosen` that is the one on this page that has
-- used the largest part, by hours or by money, as far as the reader may know.
create function public.budgets_page(page int default 1, chosen text default null, per_page int default 50) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  readable constant uuid[] := app.budget_project_ids(me);
  knows_rates constant boolean := app.can('clients.view');
  this_week constant date := date_trunc('week', app.my_day(me))::date;
  shown uuid[];
  found_all int;
  lines jsonb;
  one public.projects;
begin
  if not app.can('budgets.view') then
    raise exception 'not_yours';
  end if;
  perform app.need(per_page between 1 and 200, 'per_page');
  with listed as (
    select p.id, app.code_order(p.code) collate "C" as place from public.projects p
    where p.entity_id = me.entity_id and p.archived_at is null and p.id = any (readable)
      and (app.budget_now(me.entity_id, p.id)).id is not null
  )
  select (select count(*) from listed), array(select l.id from listed l order by l.place
    limit per_page offset (greatest(page, 1) - 1) * per_page) into found_all, shown;
  select coalesce(jsonb_agg(jsonb_build_object('code', p.code, 'name', p.name)
      || app.budget_line(app.budget_now(me.entity_id, p.id), u.minutes, u.amount, u.unpriced, knows_rates)
      order by app.code_order(p.code) collate "C"), '[]') into lines
    from app.used_by(me.entity_id, shown) u join public.projects p on p.id = u.project_id;
  -- The chosen one can be on another page of the list.
  select p.* into one from public.projects p where p.entity_id = me.entity_id and p.id = any (readable) and p.archived_at is null
    and p.code = upper(chosen) and (app.budget_now(me.entity_id, p.id)).id is not null;
  if one.id is null then
    select p.* into one from public.projects p where p.entity_id = me.entity_id and p.id = any (shown)
      and p.code = (select l ->> 'code' from jsonb_array_elements(lines) l
        order by greatest((l ->> 'used_min')::numeric / (l ->> 'budget_min')::numeric,
          (l ->> 'used_amount')::numeric / (l ->> 'budget_amount')::numeric) desc nulls last, l ->> 'code' limit 1);
  end if;
  return jsonb_build_object('found', found_all, 'projects', lines, 'today', app.my_day(me),
    'currency', (select e.currency from public.entities e where e.id = me.entity_id),
    'is_team', (app.role_of(me.id)).base not in ('super_admin', 'admin'),
    'weeks', case when one.id is not null then jsonb_build_object('code', one.code, 'name', one.name, 'minutes', (
      select jsonb_agg(jsonb_build_object('week', w.week::date, 'minutes', (
        -- In the reader's own weeks. A timer belongs to the week in which it started.
        select coalesce(round(sum(greatest(0, extract(epoch from coalesce(s.to_at, app.clock()) - s.from_at))) / 60), 0)
        from public.timer_entries e join public.tasks t on t.entity_id = e.entity_id and t.id = e.task_id
        join public.timer_segments s on s.entity_id = e.entity_id and s.timer_entry_id = e.id and s.kind = 'work'
        where e.entity_id = me.entity_id and t.project_id = one.id
          and e.started_at >= w.week::date::timestamp at time zone z.name
          and e.started_at < (w.week::date + 7)::timestamp at time zone z.name)) order by w.week)
      from generate_series(this_week - 35, this_week, interval '7 days') w (week),
        (select coalesce(app.zone_of(me.id, null), 'Asia/Kolkata') as name) z)) end);
end $$;

grant execute on function public.clients_page(int, int, int), public.client_save(uuid, jsonb, boolean), public.client_archive(uuid, boolean),
  public.client_delete(uuid), public.rates_page(int, int), public.rate_save(uuid, jsonb, boolean), public.rate_delete(uuid),
  public.exchange_rate_save(text, text, date), public.project_budget(text), public.budget_save(uuid, text, text),
  public.budgets_page(int, text, int) to authenticated;

------------------------------------------------------------------------------------------------------- over budget (P7, H3)

-- Projects whose time, budget or prices changed. The job looks at them once.
create table app.budgets_to_look_at (
  id bigint generated always as identity primary key,
  project_id uuid not null
);
-- When the job last looked at a project while a timer runs in it.
create table app.budget_looks (
  project_id uuid primary key references public.projects (id) on delete cascade,
  looked_at timestamptz not null
);

create function app.look_at_budget() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'timer_entries' then
    insert into app.budgets_to_look_at (project_id)
      select t.project_id from public.tasks t where t.id = new.task_id and t.project_id is not null;
  elsif tg_table_name = 'budgets' then
    insert into app.budgets_to_look_at (project_id) values (new.project_id);
  elsif tg_table_name = 'projects' then
    insert into app.budgets_to_look_at (project_id) values (new.id);
  elsif tg_table_name = 'tasks' then
    insert into app.budgets_to_look_at (project_id) values (new.project_id);
  elsif tg_table_name = 'users' then
    -- Another designation can have another rate.
    insert into app.budgets_to_look_at (project_id)
      select distinct t.project_id from public.timer_entries e join public.tasks t on t.entity_id = e.entity_id and t.id = e.task_id
      where e.entity_id = new.entity_id and e.person_id = new.id and t.project_id is not null;
  else
    -- A new price can change what every project of the company has used.
    insert into app.budgets_to_look_at (project_id)
      select b.project_id from public.budgets b where b.entity_id = coalesce(new.entity_id, old.entity_id) and b.amount is not null and b.told_at is null;
  end if;
  return null;
end $$;
create trigger look_at_budget after insert on public.timer_entries
  for each row when (new.state <> 'running') execute function app.look_at_budget();
create trigger look_at_budget_again after update of state, edited_by, edit_reason on public.timer_entries
  for each row when (new.state <> 'running') execute function app.look_at_budget();
create trigger look_at_budget after update of title on public.users
  for each row when (lower(trim(new.title)) is distinct from lower(trim(old.title))) execute function app.look_at_budget();
create trigger look_at_budget after insert on public.budgets for each row execute function app.look_at_budget();
-- An archived project isn't looked at, so it is when it comes back.
create trigger look_at_budget after update of client_id, archived_at on public.projects
  for each row when (new.client_id is distinct from old.client_id or (new.archived_at is null and old.archived_at is not null))
  execute function app.look_at_budget();
create trigger look_at_budget after update of project_id on public.tasks
  for each row when (new.project_id is distinct from old.project_id and new.project_id is not null) execute function app.look_at_budget();
create trigger look_at_budget after insert or update or delete on public.rates for each row execute function app.look_at_budget();
create trigger look_at_budget after insert or update on public.exchange_rates for each row execute function app.look_at_budget();

-- Tells the Admins, the project's owner and the manager of its team, once for each budget. Those who may not read rates
-- hear it when the hours are used up, and nothing about the money.
create function app.tell_over_budget(project public.projects) returns void
language plpgsql set search_path = '' as $$
declare
  budget public.budgets := app.budget_now(project.entity_id, project.id);
  used record;
  reader record;
  by_hours boolean;
begin
  if budget.id is null or budget.hours_told_at is not null or (budget.told_at is not null and budget.minutes is null) then
    return;
  end if;
  select * into used from app.used_by(project.entity_id, array[project.id]);
  by_hours := app.is_over(budget, used.minutes, null);
  if not by_hours and (budget.told_at is not null or not app.is_over(budget, null, used.amount)) then
    return;
  end if;
  update public.budgets b set told_at = coalesce(b.told_at, now()), hours_told_at = case when by_hours then now() end where b.id = budget.id;
  if budget.told_at is null then
    insert into public.alerts (entity_id, type, fired_at, detail, delivery) values (project.entity_id, 'over_budget', now(),
      jsonb_build_object('project_id', project.id, 'budget_id', budget.id, 'by', case when by_hours then 'hours' else 'money' end), 'instant');
  end if;
  for reader in
    -- Hearing about it opens nothing, so only those who can open the budget. A Super Admin steps in when no Admin can.
    with able as (
      select u as person, l.base from public.users u left join app.leaders(project.entity_id) l on l.person_id = u.id
      where u.entity_id = project.entity_id and (l.base in ('admin', 'super_admin') or u.id = project.owner_id
          or u.id = (select t.manager_id from public.teams t where t.id = project.team_id))
        and project.id = any (app.budget_project_ids(u))
    )
    select a.person, app.role_may(app.role_of((a.person).id), 'clients.view') as knows_rates from able a
    where a.base is distinct from 'super_admin' or (a.person).id = project.owner_id
      or (a.person).id = (select t.manager_id from public.teams t where t.id = project.team_id)
      or not exists (select from able o where o.base = 'admin')
  loop
    continue when case when reader.knows_rates then budget.told_at is not null else not by_hours end;
    perform app.notify((reader.person).id, 'over_budget', jsonb_build_object('code', project.code, 'name', project.name,
      'budget_min', case when by_hours then budget.minutes end, 'budget_amount', case when not by_hours then budget.amount end,
      'currency', (select e.currency from public.entities e where e.id = project.entity_id)), '/project-' || project.code);
  end loop;
end $$;

create function app.job_budgets() returns text
language plpgsql set search_path = '' as $$
declare
  project public.projects;
  problem text;
  running uuid[];
begin
  -- Adding up a whole project takes a while, so one in which a timer runs is looked at every 15 minutes. When the timer
  -- stops it is looked at right away.
  running := array(
    select distinct t.project_id from public.timer_entries e
    join public.tasks t on t.entity_id = e.entity_id and t.id = e.task_id
    left join app.budget_looks l on l.project_id = t.project_id
    where e.state = 'running' and t.project_id is not null and coalesce(l.looked_at, '-infinity') < now() - interval '15 minutes'
      and exists (select from public.budgets b where b.entity_id = t.entity_id and b.project_id = t.project_id and b.hours_told_at is null)
    limit 100);
  insert into app.budget_looks as l (project_id, looked_at) select r, now() from unnest(running) r
    on conflict on constraint budget_looks_pkey do update set looked_at = excluded.looked_at;
  for project in
    with changed as (delete from app.budgets_to_look_at l where l.id in (
      select n.id from app.budgets_to_look_at n order by n.id limit 1000 for update skip locked) returning l.project_id)
    select p.* from public.projects p where p.archived_at is null
      and p.id in (select c.project_id from changed c union select unnest(running))
  loop
    begin
      perform app.tell_over_budget(project);
    exception when others then
      problem := sqlstate || ' ' || left(sqlerrm, 150);
      insert into app.budgets_to_look_at (project_id) values (project.id);
    end;
  end loop;
  return problem;
end $$;
insert into app.jobs (name) values ('budgets');

---------------------------------------------------------------------------------------------- deleting a project (M22)

-- As before, with its budgets and its own rates.
create or replace function public.project_delete(project_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  project public.projects;
  gone uuid[];
  codes text[];
begin
  if project_delete.project_id in (select app.project_ids_seen_by(me.id)) then
    select p.* into project from public.projects p where p.id = project_delete.project_id for update;
  end if;
  if project.id is null then
    raise exception 'not_found';
  end if;
  if not app.runs_project(me, project.id) then
    raise exception 'not_yours';
  end if;
  perform from public.tasks t where t.entity_id = me.entity_id and t.project_id = project.id order by t.id for update;
  select coalesce(array_agg(t.id), '{}'), coalesce(array_agg('/task-' || t.code), '{}') into gone, codes
    from public.tasks t where t.entity_id = me.entity_id and t.project_id = project.id;
  if exists (select from public.timer_entries e where e.entity_id = me.entity_id and e.task_id = any (gone)) then
    raise exception 'has_time';
  end if;
  if exists (select from public.projects p where p.entity_id = me.entity_id and p.parent_id = project.id) then
    raise exception 'has_children';
  end if;
  perform app.write_audit(me.entity_id, me.id, 'Project deleted', 'project', project.id,
    app.project_details(project) || jsonb_build_object('tasks', cardinality(gone)), null, project.code || ' ' || project.name);

  -- A link to put a file in its place can still be open for some minutes.
  insert into app.old_files (path, delete_after)
    select f.path, now() + interval '10 minutes' from public.task_files f
    where f.entity_id = me.entity_id and f.task_id = any (gone) on conflict do nothing;
  delete from public.task_files x where x.entity_id = me.entity_id and x.task_id = any (gone);
  delete from public.recurrences x where x.entity_id = me.entity_id and x.task_id = any (gone);
  delete from public.task_labels x where x.entity_id = me.entity_id and x.task_id = any (gone);
  delete from public.task_watchers x where x.entity_id = me.entity_id and x.task_id = any (gone);
  delete from public.task_favourites x where x.entity_id = me.entity_id and x.task_id = any (gone);
  delete from public.task_comments x where x.entity_id = me.entity_id and x.task_id = any (gone);
  delete from public.task_history x where x.entity_id = me.entity_id and x.task_id = any (gone);
  delete from public.checklists x where x.entity_id = me.entity_id and x.task_id = any (gone);
  delete from public.custom_values x where x.entity_id = me.entity_id and x.task_id = any (gone);
  delete from public.task_dependencies x
    where x.entity_id = me.entity_id and (x.task_id = any (gone) or x.blocked_by_id = any (gone));
  delete from public.notifications x
    where x.entity_id = me.entity_id and x.link = any (codes || ('/project-' || project.code));
  delete from public.budgets x where x.entity_id = me.entity_id and x.project_id = project.id;
  delete from public.rates x where x.entity_id = me.entity_id and x.project_id = project.id;
  delete from public.saved_views x where x.entity_id = me.entity_id and x.project_id = project.id;
  delete from public.tasks x where x.entity_id = me.entity_id and x.project_id = project.id;
  delete from public.boards x where x.entity_id = me.entity_id and x.project_id = project.id;
  update public.custom_fields f set project_ids = array_remove(f.project_ids, project.id)
    where f.entity_id = me.entity_id and project.id = any (f.project_ids);
  delete from public.projects p where p.id = project.id;
end $$;
