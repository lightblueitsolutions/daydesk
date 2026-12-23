-- M20: projects, boards and tasks, with comments, files, watchers, labels and history, and the bell.
--
-- Everything is written by the checked functions below. 'invalid: title' and 'duplicate: code' say which box is wrong,
-- 'not_found' is for what the caller doesn't see, and 'not_yours' for what they see but may not change.

------------------------------------------------------------------------------------------------------------- numbers

alter table app.counters drop constraint counters_kind_check;
alter table app.counters add constraint counters_kind_check check (kind in ('pc', 'seat_request', 'project', 'task', 'recording'));

------------------------------------------------------------------------------------------------------------- clients

-- The page for them comes with rates (M26). A project already names its client.
create table public.clients (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  code text not null check (code ~ '^CL-[0-9]{2,}$'),
  name text not null check (char_length(trim(name)) between 2 and 120),
  country text check (char_length(country) <= 80),
  city text check (char_length(city) <= 80),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  payment_terms text check (char_length(payment_terms) <= 60),
  tax_id text check (char_length(tax_id) <= 60),
  contact_name text check (char_length(contact_name) <= 120),
  phone text check (char_length(phone) <= 30),
  email text check (char_length(email) <= 254),
  archived_at timestamptz,
  unique (entity_id, id),
  unique (entity_id, code)
);
create trigger touch before update on public.clients for each row execute function app.touch();

----------------------------------------------------------------------------------------------------- projects and boards

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  code text not null check (code ~ '^[A-Z0-9]{2,10}$' and code <> 'TSK'),
  name text not null check (char_length(trim(name)) between 2 and 120),
  parent_id uuid,
  client_id uuid,
  team_id uuid,
  owner_id uuid not null,
  status text not null default 'active' check (status in ('active', 'on_hold', 'completed')),
  start_on date,
  due_on date,
  is_billable boolean not null default false,
  archived_at timestamptz,
  last_task int not null default 0 check (last_task >= 0),
  check (due_on >= start_on),
  check (parent_id <> id),
  unique (entity_id, id),
  unique (entity_id, code),
  foreign key (entity_id, parent_id) references public.projects (entity_id, id),
  foreign key (entity_id, client_id) references public.clients (entity_id, id),
  foreign key (entity_id, team_id) references public.teams (entity_id, id),
  foreign key (entity_id, owner_id) references public.users (entity_id, id)
);
comment on column public.projects.last_task is 'The number of the newest task. Task IDs go on from it, so none is used twice.';
create index projects_parent on public.projects (entity_id, parent_id);
create index projects_client on public.projects (entity_id, client_id);
create index projects_team on public.projects (entity_id, team_id);
create index projects_owner on public.projects (entity_id, owner_id);
create trigger touch before update on public.projects for each row execute function app.touch();

create table public.boards (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  project_id uuid not null,
  name text not null check (char_length(trim(name)) between 1 and 60),
  place int not null check (place > 0),
  unique (entity_id, project_id, id),
  foreign key (entity_id, project_id) references public.projects (entity_id, id)
);
create trigger touch before update on public.boards for each row execute function app.touch();

--------------------------------------------------------------------------------------------------------------- tasks

create table public.task_types (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  name text not null check (char_length(trim(name)) between 1 and 30),
  -- Task, Subtask and Milestone, which every company has.
  is_fixed boolean not null default false,
  place int not null check (place > 0),
  unique (entity_id, id)
);
create unique index task_types_name on public.task_types (entity_id, lower(name));
create trigger touch before update on public.task_types for each row execute function app.touch();

create function app.create_task_types() returns trigger
language plpgsql set search_path = '' as $$
begin
  insert into public.task_types (entity_id, name, is_fixed, place)
    values (new.id, 'Task', true, 1), (new.id, 'Subtask', true, 2), (new.id, 'Milestone', true, 3);
  return null;
end $$;
create trigger task_types after insert on public.entities for each row execute function app.create_task_types();
insert into public.task_types (entity_id, name, is_fixed, place)
  select e.id, t.name, true, t.place from public.entities e,
    unnest(array['Task', 'Subtask', 'Milestone']) with ordinality t (name, place);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default now(),
  project_id uuid,
  board_id uuid,
  parent_id uuid,
  sequence int not null check (sequence > 0),
  code text not null check (code ~ '^([A-Z0-9]{2,10}-)?TSK-[0-9]{3,}$'),
  type_id uuid not null,
  title text not null check (char_length(trim(title)) between 1 and 200),
  description text check (char_length(description) <= 20000),
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'in_review', 'done')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  assignee_id uuid,
  created_by uuid,
  start_on date,
  due_on date,
  estimate_min int check (estimate_min between 0 and 600000),
  is_billable boolean not null default false,
  completed_at timestamptz,
  archived_at timestamptz,
  check ((project_id is null) = (board_id is null)),
  check (due_on >= start_on),
  check (parent_id <> id),
  check ((status = 'done') = (completed_at is not null)),
  unique (entity_id, id),
  unique (entity_id, code),
  foreign key (entity_id, project_id) references public.projects (entity_id, id),
  foreign key (entity_id, project_id, board_id) references public.boards (entity_id, project_id, id),
  foreign key (entity_id, parent_id) references public.tasks (entity_id, id),
  foreign key (entity_id, type_id) references public.task_types (entity_id, id),
  foreign key (entity_id, assignee_id) references public.users (entity_id, id),
  foreign key (entity_id, created_by) references public.users (entity_id, id)
);
create index tasks_board on public.tasks (entity_id, project_id, board_id);
create index tasks_parent on public.tasks (entity_id, parent_id);
create index tasks_type on public.tasks (entity_id, type_id);
create index tasks_assignee on public.tasks (entity_id, assignee_id);
create index tasks_creator on public.tasks (entity_id, created_by);
create trigger touch before update on public.tasks for each row execute function app.touch();

-- Done and its time always go together, whichever function changes the status.
create function app.note_completion() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.completed_at := case when new.status = 'done' then coalesce(new.completed_at, now()) end;
  return new;
end $$;
create trigger note_completion before insert or update of status, completed_at on public.tasks
  for each row execute function app.note_completion();

create table public.task_labels (
  entity_id uuid not null references public.entities (id),
  task_id uuid not null,
  label text not null check (char_length(trim(label)) between 1 and 30),
  primary key (entity_id, task_id, label),
  foreign key (entity_id, task_id) references public.tasks (entity_id, id)
);

create table public.task_watchers (
  entity_id uuid not null references public.entities (id),
  task_id uuid not null,
  person_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (entity_id, task_id, person_id),
  foreign key (entity_id, task_id) references public.tasks (entity_id, id),
  foreign key (entity_id, person_id) references public.users (entity_id, id)
);
create index task_watchers_person on public.task_watchers (entity_id, person_id);

create table public.task_comments (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  created_at timestamptz not null default clock_timestamp(),
  task_id uuid not null,
  author_id uuid not null,
  words text not null check (char_length(trim(words)) between 1 and 5000),
  mentions jsonb not null default '[]' check (jsonb_typeof(mentions) = 'array'),
  foreign key (entity_id, task_id) references public.tasks (entity_id, id),
  foreign key (entity_id, author_id) references public.users (entity_id, id)
);
comment on column public.task_comments.mentions is 'Whom the comment told: their id, their name, and how the comment writes it.';
create index task_comments_task on public.task_comments (entity_id, task_id, created_at);
create index task_comments_author on public.task_comments (entity_id, author_id);

create table public.task_files (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  created_at timestamptz not null default clock_timestamp(),
  task_id uuid not null,
  added_by uuid not null,
  name text not null check (char_length(trim(name)) between 1 and 200),
  kind text not null check (char_length(kind) between 1 and 120),
  bytes bigint not null check (bytes between 1 and 26214400),
  -- Where it is in the file store. Random, and says nothing about what is inside.
  path text not null unique,
  -- Empty until the whole file has arrived. Nobody sees it before.
  ready_at timestamptz,
  foreign key (entity_id, task_id) references public.tasks (entity_id, id),
  foreign key (entity_id, added_by) references public.users (entity_id, id)
);
create index task_files_task on public.task_files (entity_id, task_id, created_at);
create index task_files_person on public.task_files (entity_id, added_by);

create table public.task_history (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  -- Every change of one save has its own moment, so they stay in order.
  created_at timestamptz not null default clock_timestamp(),
  task_id uuid not null,
  actor_id uuid,
  actor_name text not null,
  field text not null check (field in ('created', 'title', 'description', 'status', 'priority', 'assignee', 'start_on',
    'due_on', 'estimate_min', 'type', 'board', 'parent', 'is_billable', 'labels', 'file', 'archived')),
  was text,
  now_is text,
  foreign key (entity_id, task_id) references public.tasks (entity_id, id)
);
comment on column public.task_history.actor_id is 'No foreign key, so the row outlives the person, as in the audit trail.';
create index task_history_task on public.task_history (entity_id, task_id, created_at desc);

------------------------------------------------------------------------------------------------------------ the bell

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references public.entities (id),
  created_at timestamptz not null default clock_timestamp(),
  person_id uuid not null,
  event text not null check (event ~ '^[a-z_]{3,40}$'),
  -- What the words are made from. The website knows the words for each event.
  facts jsonb not null default '{}' check (jsonb_typeof(facts) = 'object'),
  link text check (link ~ '^/[a-zA-Z0-9]'),
  seen_at timestamptz,
  foreign key (entity_id, person_id) references public.users (entity_id, id)
);
create index notifications_person on public.notifications (entity_id, person_id, created_at desc);
create index notifications_oldest on public.notifications (created_at);

-- Tells one person something. A person who left is told nothing.
create function app.notify(person uuid, event text, facts jsonb, link text) returns void
language sql volatile set search_path = '' as $$
  insert into public.notifications (entity_id, person_id, event, facts, link)
    select u.entity_id, u.id, notify.event, notify.facts, notify.link
    from public.users u where u.id = person and u.status <> 'deactivated';
$$;

create function public.bell() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant uuid := app.my_user_id();
  customer constant uuid := app.my_entity_id();
  oldest constant timestamptz := now() - interval '90 days';
begin
  if me is null then
    raise exception 'forbidden';
  end if;
  return jsonb_build_object(
    'waiting', (
      select count(*) from public.notifications n
      where n.entity_id = customer and n.person_id = me and n.created_at > oldest and n.seen_at is null),
    'notices', (
      select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'at', n.created_at, 'event', n.event, 'facts', n.facts,
        'link', n.link, 'seen', n.seen_at is not null) order by n.created_at desc), '[]')
      from (
        select * from public.notifications one
        where one.entity_id = customer and one.person_id = me and one.created_at > oldest
        order by one.created_at desc limit 50) n));
end $$;

-- The person has looked at everything up to the newest one that the page showed.
create function public.bell_seen(up_to timestamptz) returns void
language sql volatile security definer set search_path = '' as $$
  update public.notifications n set seen_at = now()
  where n.entity_id = app.my_entity_id() and n.person_id = app.my_user_id() and n.seen_at is null and n.created_at <= up_to;
$$;

create function app.job_notifications() returns text
language sql volatile set search_path = '' as $$
  delete from public.notifications where created_at < now() - interval '90 days';
  select null::text;
$$;
insert into app.jobs (name) values ('notifications');
create or replace function app.job_is_due(job text, last_done timestamptz, at timestamptz) returns boolean
language sql stable set search_path = '' as $$
  select case job
    when 'subscription' then last_done < app.last_time('06:00', at)
    when 'usage' then last_done < app.last_time('03:00', at)
    when 'slices' then last_done <= at - interval '1 day'
    when 'notifications' then last_done <= at - interval '1 day'
    when 'rollout' then last_done <= at - interval '15 minutes'
    when 'day_close' then last_done <= at - interval '5 minutes'
    else last_done <= at end;
$$;

---------------------------------------------------------------------------------------------------------- who sees what

-- The same as app.my_person_ids(), for anyone. A comment has to know who else can see its task.
create function app.people_seen_by(person uuid) returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
declare
  me public.users;
  base text;
  whole_chain boolean;
begin
  select * into me from public.users where id = person;
  if me.id is null then
    return '{}';
  end if;
  base := (select r.base from public.roles r where r.id = me.role_id);
  if base in ('super_admin', 'admin') then
    return array(select id from public.users where entity_id = me.entity_id);
  end if;
  if base = 'employee' then
    return array[me.id];
  end if;
  whole_chain := (select reporting_chain = 'whole' from public.entities where id = me.entity_id);
  return array(
    with recursive reports (manager_id, person_id) as (
      -- Teams only. A reporting manager gets notices and approvals, which open nothing (03-screens.md section 18, P7).
      select t.manager_id, m.user_id
      from public.teams t join public.team_members m on m.entity_id = t.entity_id and m.team_id = t.id
      where t.entity_id = me.entity_id
    ),
    below (id) as (
      select r.person_id from reports r where r.manager_id = me.id
      union
      select r.person_id from below b join reports r on r.manager_id = b.id where whole_chain
    )
    select me.id
    union
    ((select id from below union select app.scope_side_people(me.entity_id, me.scope_set_id, 'include'))
      except select app.scope_side_people(me.entity_id, me.scope_set_id, 'exclude')));
end $$;
create or replace function app.my_person_ids() returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
begin
  return app.people_seen_by(app.my_user_id());
end $$;

-- Someone who can sign in and has the Work module, or nobody.
create function app.work_person(person uuid) returns public.users
language plpgsql stable set search_path = '' as $$
declare
  found_one public.users;
begin
  select u.* into found_one from public.users u
    where u.id = person and u.status = 'active' and u.has_work_login and app.role_may(app.role_of(u.id), 'work.view');
  return found_one;
end $$;

-- The projects a person is part of: they own it, or, unless they are an Employee, they are in its team or see the person
-- who runs that team.
create function app.team_project_ids(person public.users) returns uuid[]
language plpgsql stable set search_path = '' as $$
declare
  is_employee constant boolean := (select r.base = 'employee' from public.roles r where r.id = person.role_id);
  people uuid[];
begin
  if is_employee then
    return array(select p.id from public.projects p where p.entity_id = person.entity_id and p.owner_id = person.id);
  end if;
  people := app.people_seen_by(person.id);
  return array(
    select p.id from public.projects p left join public.teams t on t.id = p.team_id
    where p.entity_id = person.entity_id and (p.owner_id = person.id or t.manager_id = any (people)
      or exists (
        select from public.team_members m
        where m.entity_id = p.entity_id and m.team_id = p.team_id and m.user_id = person.id)));
end $$;

-- The one place that says who sees a task: everything for Super Admins and Admins; for the others the tasks of their
-- projects, of the people they see, and those they made. Watching a task opens nothing. `only_task` asks about one.
create function app.task_ids_seen_by(person uuid, only_task uuid default null) returns setof uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.work_person(person);
  base text;
  people uuid[];
  projects uuid[];
begin
  if me.id is null then
    return;
  end if;
  base := (select r.base from public.roles r where r.id = me.role_id);
  if base in ('super_admin', 'admin') then
    return query select t.id from public.tasks t
      where t.entity_id = me.entity_id and (only_task is null or t.id = only_task);
    return;
  end if;
  people := app.people_seen_by(me.id);
  projects := app.team_project_ids(me);
  return query select t.id from public.tasks t
    where t.entity_id = me.entity_id and (only_task is null or t.id = only_task) and (
      t.assignee_id = any (people) or t.created_by = me.id or t.project_id = any (projects));
end $$;

-- Their own projects, and those in which they see a task.
create function app.project_ids_seen_by(person uuid) returns setof uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.work_person(person);
  mine uuid[];
begin
  if me.id is null then
    return;
  end if;
  if (select r.base from public.roles r where r.id = me.role_id) in ('super_admin', 'admin') then
    return query select p.id from public.projects p where p.entity_id = me.entity_id;
    return;
  end if;
  mine := app.team_project_ids(me);
  return query
    select unnest(mine)
    union
    select t.project_id from public.tasks t
    where t.project_id is not null and t.id in (select app.task_ids_seen_by(me.id));
end $$;

create function app.my_task_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select app.task_ids_seen_by(app.my_user_id());
$$;
create function app.my_project_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select app.project_ids_seen_by(app.my_user_id());
$$;

-- Everyone who can see one task. Employees see their own work only, so nobody else among them is asked about.
create function app.viewers_of(task public.tasks) returns setof uuid
language plpgsql stable set search_path = '' as $$
begin
  return query
    select u.id from public.users u join public.roles r on r.id = u.role_id
    where u.entity_id = task.entity_id and u.status = 'active' and u.has_work_login
      and (r.base <> 'employee' or u.id in (task.assignee_id, task.created_by)
        or u.id = (select p.owner_id from public.projects p where p.id = task.project_id))
      and exists (select from app.task_ids_seen_by(u.id, task.id));
end $$;

alter table public.clients enable row level security;
alter table public.projects enable row level security;
alter table public.boards enable row level security;
alter table public.task_types enable row level security;
alter table public.tasks enable row level security;
alter table public.task_labels enable row level security;
alter table public.task_watchers enable row level security;
alter table public.task_comments enable row level security;
alter table public.task_files enable row level security;
alter table public.task_history enable row level security;
alter table public.notifications enable row level security;
create policy clients_read on public.clients for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('clients.view')));
create policy projects_read on public.projects for select to authenticated
  using (entity_id = (select app.my_entity_id()) and id in (select app.my_project_ids()));
create policy boards_read on public.boards for select to authenticated
  using (entity_id = (select app.my_entity_id()) and project_id in (select app.my_project_ids()));
create policy task_types_read on public.task_types for select to authenticated
  using (entity_id = (select app.my_entity_id()) and (select app.can('work.view')));
create policy tasks_read on public.tasks for select to authenticated
  using (entity_id = (select app.my_entity_id()) and id in (select app.my_task_ids()));
create policy task_labels_read on public.task_labels for select to authenticated
  using (entity_id = (select app.my_entity_id()) and task_id in (select app.my_task_ids()));
create policy task_watchers_read on public.task_watchers for select to authenticated
  using (entity_id = (select app.my_entity_id()) and task_id in (select app.my_task_ids()));
create policy task_comments_read on public.task_comments for select to authenticated
  using (entity_id = (select app.my_entity_id()) and task_id in (select app.my_task_ids()));
create policy task_files_read on public.task_files for select to authenticated
  using (entity_id = (select app.my_entity_id()) and task_id in (select app.my_task_ids()));
create policy task_history_read on public.task_history for select to authenticated
  using (entity_id = (select app.my_entity_id()) and task_id in (select app.my_task_ids()));
create policy notifications_read on public.notifications for select to authenticated
  using (entity_id = (select app.my_entity_id()) and person_id = (select app.my_user_id()));
grant select on public.clients, public.projects, public.boards, public.task_types, public.tasks, public.task_labels,
  public.task_watchers, public.task_comments, public.task_files, public.task_history, public.notifications
  to authenticated;

------------------------------------------------------------------------------------------------------------- helpers

-- The caller, once they have the Work module.
create function app.need_work() returns public.users
language plpgsql stable set search_path = '' as $$
declare
  me constant public.users := app.work_person(app.my_user_id());
begin
  if me.id is null then
    raise exception 'forbidden';
  end if;
  return me;
end $$;

create function app.padded(number int, digits int) returns text
language sql immutable set search_path = '' as $$
  select lpad(number::text, greatest(digits, length(number::text)), '0');
$$;

-- What a box held, as a date. Anything else is refused by the name of the box.
create function app.typed_date(box text, typed text) returns date
language plpgsql immutable set search_path = '' as $$
declare
  answer date;
begin
  if coalesce(typed, '') = '' then
    return null;
  end if;
  begin
    answer := case when typed ~ '^\d{4}-\d{2}-\d{2}$' then typed::date end;
  exception when datetime_field_overflow or invalid_datetime_format then
    answer := null;
  end;
  perform app.need(answer between '2000-01-01' and '2100-12-31', box);
  return answer;
end $$;

create function app.is_view_only(person public.users) returns boolean
language sql stable set search_path = '' as $$
  select r.base = 'view_only' from public.roles r where r.id = person.role_id;
$$;

-- Who reads the name of a project's client: people who may open clients, and those who make projects and pick one.
create function app.knows_clients(me public.users) returns boolean
language sql stable set search_path = '' as $$
  select app.role_may(app.role_of(me.id), 'clients.view') or app.role_may(app.role_of(me.id), 'work.manage');
$$;

-- Whether a person may change a project: Admins, and the Managers who are part of it.
create function app.runs_project(me public.users, project uuid) returns boolean
language plpgsql stable set search_path = '' as $$
begin
  return app.role_may(app.role_of(me.id), 'work.manage')
    and (app.sees_everyone() or project = any (app.team_project_ids(me)));
end $$;

-- Whether a person may change a task they see: their own, or one of a project they run. A Manager also changes the
-- standalone tasks of the people they see.
create function app.edits_task(me public.users, task public.tasks) returns boolean
language plpgsql stable set search_path = '' as $$
begin
  if app.is_view_only(me) then
    return false;
  end if;
  return coalesce(me.id in (task.assignee_id, task.created_by), false)
    or case when task.project_id is null then app.role_may(app.role_of(me.id), 'work.manage')
      else app.runs_project(me, task.project_id) end;
end $$;

-- A task that the caller sees, held until the change is made. `to_edit` also asks whether they may change it.
create function app.task_to_change(me public.users, task uuid, to_edit boolean) returns public.tasks
language plpgsql volatile set search_path = '' as $$
declare
  found_one public.tasks;
begin
  if exists (select from app.task_ids_seen_by(me.id, task)) then
    select t.* into found_one from public.tasks t where t.id = task for no key update;
  end if;
  if found_one.id is null then
    raise exception 'not_found';
  end if;
  if app.is_view_only(me) or (to_edit and not app.edits_task(me, found_one)) then
    raise exception 'not_yours';
  end if;
  return found_one;
end $$;

create function app.task_name(task public.tasks) returns text
language sql immutable set search_path = '' as $$
  select task.code || ' ' || task.title;
$$;

create function app.labels_of(task public.tasks) returns text[]
language sql stable set search_path = '' as $$
  select array(select l.label from public.task_labels l
    where l.entity_id = task.entity_id and l.task_id = task.id order by lower(l.label), l.label);
$$;

-- A task in words, for its history and the audit trail. The description isn't copied: it can be very long.
create function app.task_details(task public.tasks) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('title', task.title, 'status', task.status, 'priority', task.priority,
    'assignee', (select app.full_name(u) from public.users u where u.id = task.assignee_id),
    'start_on', task.start_on, 'due_on', task.due_on, 'estimate_min', task.estimate_min,
    'type', (select t.name from public.task_types t where t.id = task.type_id),
    'board', (select b.name from public.boards b where b.id = task.board_id),
    'parent', (select t.code from public.tasks t where t.id = task.parent_id),
    'is_billable', task.is_billable,
    'labels', nullif(array_to_string(app.labels_of(task), ', '), ''));
$$;

create function app.write_history(me public.users, task public.tasks, field text, was text, now_is text) returns void
language sql volatile set search_path = '' as $$
  insert into public.task_history (entity_id, task_id, actor_id, actor_name, field, was, now_is)
    values (task.entity_id, task.id, me.id, app.full_name(me), write_history.field, write_history.was, write_history.now_is);
$$;

-- One history row for each field that differs, and one row in the audit trail for all of them.
create function app.note_task_change(me public.users, was public.tasks, was_details jsonb, now_is public.tasks) returns void
language plpgsql volatile set search_path = '' as $$
declare
  now_details constant jsonb := app.task_details(now_is);
  new_words constant boolean := was.description is distinct from now_is.description;
  field text;
begin
  if was_details = now_details and not new_words then
    return;
  end if;
  foreach field in array array['title', 'description', 'status', 'priority', 'assignee', 'start_on', 'due_on',
    'estimate_min', 'type', 'board', 'parent', 'is_billable', 'labels'] loop
    if field = 'description' and new_words then
      perform app.write_history(me, now_is, field, null, null);
    elsif was_details ->> field is distinct from now_details ->> field then
      perform app.write_history(me, now_is, field, was_details ->> field, now_details ->> field);
    end if;
  end loop;
  perform app.write_audit(me.entity_id, me.id, 'Task changed', 'task', now_is.id, was_details,
    now_details || case when new_words then '{"description": "changed"}' else '{}' end::jsonb, app.task_name(now_is));
end $$;

create function app.tell_assignee(me public.users, task public.tasks) returns void
language plpgsql volatile set search_path = '' as $$
begin
  if task.assignee_id is distinct from me.id and task.assignee_id is not null then
    perform app.notify(task.assignee_id, 'task_assigned',
      jsonb_build_object('code', task.code, 'title', task.title, 'due_on', task.due_on, 'by', app.full_name(me)),
      '/task-' || task.code);
  end if;
end $$;

------------------------------------------------------------------------------------------------------- saving projects

create function app.project_details(project public.projects) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('code', project.code, 'name', project.name, 'status', project.status,
    'parent', (select p.code from public.projects p where p.id = project.parent_id),
    'client', (select c.name from public.clients c where c.id = project.client_id),
    'team', (select t.name from public.teams t where t.id = project.team_id),
    'owner', (select app.full_name(u) from public.users u where u.id = project.owner_id),
    'start_on', project.start_on, 'due_on', project.due_on, 'is_billable', project.is_billable,
    'boards', (select string_agg(b.name, ', ' order by b.place) from public.boards b
      where b.entity_id = project.entity_id and b.project_id = project.id));
$$;

-- The next code that nobody has used. Codes that people typed themselves are stepped over.
create function app.free_project_number(customer uuid, after_number int) returns int
language plpgsql stable set search_path = '' as $$
declare
  turn int := after_number + 1;
begin
  while exists (select from public.projects p where p.entity_id = customer and p.code = 'P' || app.padded(turn, 3)) loop
    turn := turn + 1;
  end loop;
  return turn;
end $$;
create function app.next_project_code(customer uuid) returns text
language plpgsql volatile set search_path = '' as $$
declare
  number int := app.next_number(customer, 'project');
begin
  number := app.free_project_number(customer, number - 1);
  update app.counters c set last = number where c.entity_id = customer and c.kind = 'project';
  return 'P' || app.padded(number, 3);
end $$;

-- The boards as the form sent them: in order, with an id for those that were there. Only those that the form removed go.
-- One that someone else added meanwhile stays, after the others.
create function app.save_boards(project public.projects, typed jsonb, removed jsonb) returns void
language plpgsql volatile set search_path = '' as $$
declare
  board record;
  kept uuid[];
  gone uuid[];
begin
  perform app.need(jsonb_typeof(typed) = 'array' and jsonb_array_length(typed) between 1 and 30
    and jsonb_typeof(removed) = 'array', 'boards');
  kept := array(select app.typed_id('boards', one ->> 'id') from jsonb_array_elements(typed) one where one ->> 'id' <> '');
  gone := array(select app.typed_id('boards', one) from jsonb_array_elements_text(removed) one);
  perform app.need(cardinality(kept) = (
    select count(*) from public.boards b
    where b.entity_id = project.entity_id and b.project_id = project.id and b.id = any (kept)), 'boards');
  if exists (
    select from public.tasks t
    where t.entity_id = project.entity_id and t.project_id = project.id and t.board_id = any (gone)) then
    raise exception 'in_use: boards';
  end if;
  delete from public.boards b where b.entity_id = project.entity_id and b.project_id = project.id and b.id = any (gone);
  update public.boards b set place = jsonb_array_length(typed) + other.place
    from (
      select o.id, row_number() over (order by o.place, o.created_at) as place from public.boards o
      where o.entity_id = project.entity_id and o.project_id = project.id and o.id <> all (kept)) other
    where b.id = other.id;
  for board in
    select app.typed_id('boards', one ->> 'id') as id, app.typed('boards', one ->> 'name', 1, 60) as name, place
    from jsonb_array_elements(typed) with ordinality item (one, place)
  loop
    if board.id is null then
      insert into public.boards (entity_id, project_id, name, place)
        values (project.entity_id, project.id, board.name, board.place);
    else
      update public.boards b set name = board.name, place = board.place
        where b.id = board.id and (b.name, b.place) is distinct from (board.name, board.place::int);
    end if;
  end loop;
  if exists (
    select from public.boards b where b.entity_id = project.entity_id and b.project_id = project.id
    group by lower(b.name) having count(*) > 1) then
    raise exception 'duplicate: boards';
  end if;
end $$;

-- Adds a project, or changes the boxes that were sent. The website makes the id of a new one, so a form that is sent
-- twice adds one project and gets the same answer. If it was changed in between, the later words count.
create function public.project_save(project_id uuid, typed jsonb, is_new boolean) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  was public.projects;
  now_is public.projects;
  was_details jsonb;
  now_details jsonb;
begin
  if is_new then
    if not app.role_may(app.role_of(me.id), 'work.manage') then
      raise exception 'not_yours';
    end if;
    perform app.need(project_save.project_id is not null, 'id');
    perform pg_advisory_xact_lock(hashtextextended('project ' || project_save.project_id, 0));
    select p.* into was from public.projects p where p.id = project_save.project_id;
    if was.id is not null then
      if was.owner_id <> me.id or was.entity_id <> me.entity_id then
        raise exception 'not_found';
      end if;
      if coalesce(nullif(upper(trim(typed ->> 'code')), ''), was.code) <> was.code then
        raise exception 'already_added';
      end if;
      return public.project_save(was.id, typed - 'boards', false);
    end if;
    now_is.id := project_save.project_id;
    now_is.entity_id := me.entity_id;
    now_is.owner_id := me.id;
    now_is.status := 'active';
    now_is.is_billable := false;
  else
    if project_save.project_id in (select app.project_ids_seen_by(me.id)) then
      if typed ? 'parent_id' then
        -- Two parents that are set at the same moment could make a circle that neither of them sees. Held before the
        -- project itself, so that nobody who waits here stands in the way.
        perform pg_advisory_xact_lock(hashtextextended('project parents ' || me.entity_id, 0));
      end if;
      select p.* into was from public.projects p where p.id = project_save.project_id for no key update;
    end if;
    if was.id is null then
      raise exception 'not_found';
    end if;
    if not app.runs_project(me, was.id) then
      raise exception 'not_yours';
    end if;
    now_is := was;
    was_details := app.project_details(was);
  end if;

  if is_new or typed ? 'name' then
    now_is.name := app.typed('name', typed ->> 'name', 2, 120);
  end if;
  if typed ? 'status' then
    now_is.status := typed ->> 'status';
    perform app.need(now_is.status in ('active', 'on_hold', 'completed'), 'status');
  end if;
  if typed ? 'start_on' then
    now_is.start_on := app.typed_date('start_on', typed ->> 'start_on');
  end if;
  if typed ? 'due_on' then
    now_is.due_on := app.typed_date('due_on', typed ->> 'due_on');
  end if;
  perform app.need(coalesce(now_is.due_on >= now_is.start_on, true), 'due_on');
  if typed ? 'is_billable' then
    now_is.is_billable := coalesce((typed ->> 'is_billable')::boolean, false);
  end if;
  -- What a project already points at may stay, even when the caller could no longer pick it.
  if typed ? 'client_id' then
    now_is.client_id := app.typed_id('client', typed ->> 'client_id');
    perform app.need(now_is.client_id is null or now_is.client_id is not distinct from was.client_id or exists (
      select from public.clients c where c.entity_id = me.entity_id and c.id = now_is.client_id and c.archived_at is null),
      'client');
  end if;
  if typed ? 'team_id' then
    now_is.team_id := app.typed_id('team', typed ->> 'team_id');
    perform app.need(now_is.team_id is null or now_is.team_id is not distinct from was.team_id or (
      now_is.team_id = any (app.my_team_ids())), 'team');
  end if;
  if typed ? 'owner_id' then
    now_is.owner_id := app.typed_id('owner', typed ->> 'owner_id');
    perform app.need(now_is.owner_id is not distinct from was.owner_id or exists (
      select from app.leaders(me.entity_id) one
      where one.person_id = now_is.owner_id and one.person_id = any (app.my_person_ids())
        and (app.work_person(one.person_id)).id is not null), 'owner');
  end if;
  if typed ? 'parent_id' then
    now_is.parent_id := app.typed_id('parent', typed ->> 'parent_id');
    if now_is.parent_id is distinct from was.parent_id and now_is.parent_id is not null then
      perform app.need(now_is.parent_id in (select app.project_ids_seen_by(me.id)) and not exists (
        with recursive above (id) as (
          select now_is.parent_id
          union
          select p.parent_id from above a join public.projects p on p.id = a.id where p.parent_id is not null
        )
        select from above a where a.id = now_is.id), 'parent');
    end if;
  end if;

  if is_new then
    now_is.code := upper(app.typed('code', typed ->> 'code', 0, 10));
    perform app.need(now_is.code is null or (now_is.code ~ '^[A-Z0-9]{2,10}$' and now_is.code <> 'TSK'), 'code');
    now_is.code := coalesce(now_is.code, app.next_project_code(me.entity_id));
    insert into public.projects (id, entity_id, code, name, parent_id, client_id, team_id, owner_id, status, start_on,
        due_on, is_billable)
      values (now_is.id, now_is.entity_id, now_is.code, now_is.name, now_is.parent_id, now_is.client_id, now_is.team_id,
        now_is.owner_id, now_is.status, now_is.start_on, now_is.due_on, now_is.is_billable);
    perform app.save_boards(now_is, coalesce(typed -> 'boards', '[{"name": "Main"}]'), '[]');
  else
    update public.projects p set name = now_is.name, parent_id = now_is.parent_id, client_id = now_is.client_id,
        team_id = now_is.team_id, owner_id = now_is.owner_id, status = now_is.status, start_on = now_is.start_on,
        due_on = now_is.due_on, is_billable = now_is.is_billable
      where p.id = now_is.id;
    if typed ? 'boards' then
      perform app.save_boards(now_is, typed -> 'boards', coalesce(typed -> 'boards_removed', '[]'));
    end if;
  end if;
  now_details := app.project_details(now_is);
  if was_details is distinct from now_details then
    perform app.write_audit(me.entity_id, me.id, case when is_new then 'Project added' else 'Project changed' end,
      'project', now_is.id, was_details, now_details, now_is.code || ' ' || now_is.name);
  end if;
  return now_is.code;
exception when unique_violation then
  raise exception 'duplicate: code';
end $$;

create function public.project_archive(project_id uuid, archived boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  project public.projects;
begin
  if project_archive.project_id in (select app.project_ids_seen_by(me.id)) then
    select p.* into project from public.projects p where p.id = project_archive.project_id for no key update;
  end if;
  if project.id is null then
    raise exception 'not_found';
  end if;
  if not app.runs_project(me, project.id) then
    raise exception 'not_yours';
  end if;
  if (project.archived_at is not null) = archived then
    return;
  end if;
  update public.projects p set archived_at = case when archived then now() end where p.id = project.id;
  perform app.write_audit(me.entity_id, me.id, case when archived then 'Project archived' else 'Project brought back' end,
    'project', project.id, null, null, project.code || ' ' || project.name);
end $$;

---------------------------------------------------------------------------------------------------------- saving tasks

-- The next number inside a project. The project's row stays locked until the save is finished, so two people who add a
-- task at the same moment get different IDs.
create function app.next_task_number(project uuid) returns int
language sql volatile set search_path = '' as $$
  update public.projects p set last_task = p.last_task + 1 where p.id = project returning p.last_task;
$$;

create function app.save_labels(task public.tasks, typed jsonb) returns void
language plpgsql volatile set search_path = '' as $$
declare
  labels text[];
begin
  perform app.need(jsonb_typeof(typed) = 'array' and jsonb_array_length(typed) <= 20, 'labels');
  labels := array(select distinct app.typed('labels', one, 1, 30) from jsonb_array_elements_text(typed) one);
  delete from public.task_labels l where l.entity_id = task.entity_id and l.task_id = task.id and l.label <> all (labels);
  insert into public.task_labels (entity_id, task_id, label)
    select task.entity_id, task.id, unnest(labels) on conflict do nothing;
end $$;

-- Adds a task, or changes the boxes that were sent. A repeated form adds one task, as with projects.
create function public.task_save(task_id uuid, typed jsonb, is_new boolean) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  was public.tasks;
  now_is public.tasks;
  was_details jsonb;
  parent public.tasks;
  project public.projects;
begin
  if is_new then
    if app.is_view_only(me) then
      raise exception 'not_yours';
    end if;
    perform app.need(task_save.task_id is not null, 'id');
    perform pg_advisory_xact_lock(hashtextextended('task ' || task_save.task_id, 0));
    select t.* into was from public.tasks t where t.id = task_save.task_id;
    if was.id is not null then
      if was.created_by is distinct from me.id or was.entity_id <> me.entity_id then
        raise exception 'not_found';
      end if;
      -- Its ID carries the project, so that can't be another one now.
      if nullif(typed ->> 'parent_id', '') is null and typed ->> 'project_id' is distinct from was.project_id::text then
        raise exception 'already_added';
      end if;
      return public.task_save(was.id, typed - 'project_id', false);
    end if;
    now_is.id := task_save.task_id;
    now_is.entity_id := me.entity_id;
    now_is.created_by := me.id;
    now_is.status := 'todo';
    now_is.priority := 'normal';
  else
    if nullif(typed ->> 'parent_id', '') is not null then
      -- Both are held in one order, or two people who put each task under the other would wait for each other for ever.
      perform from public.tasks t
        where t.entity_id = me.entity_id and t.id in (task_save.task_id, app.typed_id('parent', typed ->> 'parent_id'))
        order by t.id for no key update;
    end if;
    was := app.task_to_change(me, task_save.task_id, true);
    now_is := was;
    was_details := app.task_details(was);
  end if;

  if is_new or typed ? 'title' then
    now_is.title := app.typed('title', typed ->> 'title', 1, 200);
  end if;
  if typed ? 'description' then
    now_is.description := app.typed('description', typed ->> 'description', 0, 20000);
  end if;
  if typed ? 'status' then
    now_is.status := typed ->> 'status';
    perform app.need(now_is.status in ('todo', 'in_progress', 'in_review', 'done'), 'status');
  end if;
  if typed ? 'priority' then
    now_is.priority := typed ->> 'priority';
    perform app.need(now_is.priority in ('low', 'normal', 'high', 'urgent'), 'priority');
  end if;
  if typed ? 'start_on' then
    now_is.start_on := app.typed_date('start_on', typed ->> 'start_on');
  end if;
  if typed ? 'due_on' then
    now_is.due_on := app.typed_date('due_on', typed ->> 'due_on');
  elsif nullif(typed ->> 'due_in', '') is not null then
    perform app.need(typed ->> 'due_in' ~ '^[0-9]{1,3}$', 'due_in');
    now_is.due_on := app.my_day(me) + (typed ->> 'due_in')::int;
  end if;
  perform app.need(coalesce(now_is.due_on >= now_is.start_on, true), 'due_on');
  if typed ? 'estimate_min' then
    perform app.need(typed ->> 'estimate_min' is null or typed ->> 'estimate_min' ~ '^[0-9]{1,6}$', 'estimate');
    now_is.estimate_min := (typed ->> 'estimate_min')::int;
    perform app.need(coalesce(now_is.estimate_min <= 600000, true), 'estimate');
  end if;

  -- A subtask lies in its parent's project, one level deep. So nothing can depend on itself this way.
  if typed ? 'parent_id' then
    now_is.parent_id := app.typed_id('parent', typed ->> 'parent_id');
    if now_is.parent_id is not null and now_is.parent_id is distinct from was.parent_id then
      if exists (select from app.task_ids_seen_by(me.id, now_is.parent_id)) then
        -- Held, so that nobody makes the parent a subtask at the same moment.
        select t.* into parent from public.tasks t where t.id = now_is.parent_id for no key update;
      end if;
      perform app.need(parent.id is not null and parent.id <> now_is.id and parent.parent_id is null
        and parent.archived_at is null and (is_new or parent.project_id is not distinct from was.project_id)
        and not exists (select from public.tasks t where t.entity_id = me.entity_id and t.parent_id = now_is.id), 'parent');
    end if;
  end if;

  -- The ID carries the project, so a task never moves to another one.
  if is_new then
    now_is.project_id := case when parent.id is not null then parent.project_id
      else app.typed_id('project', typed ->> 'project_id') end;
    if now_is.project_id is not null then
      select p.* into project from public.projects p
        where p.id = now_is.project_id and p.archived_at is null and p.id in (select app.project_ids_seen_by(me.id));
      perform app.need(project.id is not null, 'project');
    end if;
    now_is.is_billable := coalesce(project.is_billable, false);
    now_is.board_id := coalesce(parent.board_id, (
      select b.id from public.boards b where b.entity_id = me.entity_id and b.project_id = project.id
      order by b.place limit 1));
  elsif typed ? 'project_id' then
    perform app.need(app.typed_id('project', typed ->> 'project_id') is not distinct from was.project_id, 'project');
  end if;
  if nullif(typed ->> 'board_id', '') is not null then
    now_is.board_id := app.typed_id('board', typed ->> 'board_id');
    perform app.need(exists (
      select from public.boards b
      where b.entity_id = me.entity_id and b.project_id = now_is.project_id and b.id = now_is.board_id), 'board');
  end if;
  if typed ? 'is_billable' then
    now_is.is_billable := coalesce((typed ->> 'is_billable')::boolean, false);
  end if;

  if nullif(typed ->> 'type_id', '') is not null then
    now_is.type_id := app.typed_id('type', typed ->> 'type_id');
    perform app.need(exists (
      select from public.task_types t where t.entity_id = me.entity_id and t.id = now_is.type_id), 'type');
  end if;
  -- Going under a parent makes a plain task a subtask, and leaving it makes it a task again.
  if now_is.type_id is null or (now_is.parent_id is distinct from was.parent_id and exists (
    select from public.task_types t where t.id = now_is.type_id and t.is_fixed
      and t.name = case when now_is.parent_id is null then 'Subtask' else 'Task' end)) then
    now_is.type_id := (select t.id from public.task_types t where t.entity_id = me.entity_id and t.is_fixed
      and t.name = case when now_is.parent_id is null then 'Task' else 'Subtask' end);
  end if;

  if is_new or typed ? 'assignee_id' then
    now_is.assignee_id := app.typed_id('assignee', typed ->> 'assignee_id');
    if is_new or now_is.assignee_id is distinct from was.assignee_id then
      perform app.need((app.work_person(now_is.assignee_id)).id is not null
        and now_is.assignee_id = any (app.my_person_ids())
        and not (select app.is_view_only(u) from public.users u where u.id = now_is.assignee_id), 'assignee');
    end if;
  end if;

  if is_new then
    now_is.sequence := case when now_is.project_id is null then app.next_number(me.entity_id, 'task')
      else app.next_task_number(now_is.project_id) end;
    now_is.code := case when now_is.project_id is null then 'TSK-' || app.padded(now_is.sequence, 4)
      else project.code || '-TSK-' || app.padded(now_is.sequence, 3) end;
    insert into public.tasks (id, entity_id, project_id, board_id, parent_id, sequence, code, type_id, title, description,
        status, priority, assignee_id, created_by, start_on, due_on, estimate_min, is_billable)
      values (now_is.id, now_is.entity_id, now_is.project_id, now_is.board_id, now_is.parent_id, now_is.sequence,
        now_is.code, now_is.type_id, now_is.title, now_is.description, now_is.status, now_is.priority, now_is.assignee_id,
        now_is.created_by, now_is.start_on, now_is.due_on, now_is.estimate_min, now_is.is_billable);
  else
    update public.tasks t set title = now_is.title, description = now_is.description, status = now_is.status,
        priority = now_is.priority, start_on = now_is.start_on, due_on = now_is.due_on,
        estimate_min = now_is.estimate_min, parent_id = now_is.parent_id, board_id = now_is.board_id,
        type_id = now_is.type_id, assignee_id = now_is.assignee_id, is_billable = now_is.is_billable
      where t.id = now_is.id;
  end if;
  if typed ? 'labels' then
    perform app.save_labels(now_is, typed -> 'labels');
  end if;
  if is_new then
    insert into public.task_watchers (entity_id, task_id, person_id) values (me.entity_id, now_is.id, me.id);
    perform app.write_history(me, now_is, 'created', null, null);
    perform app.write_audit(me.entity_id, me.id, 'Task added', 'task', now_is.id, null, app.task_details(now_is),
      app.task_name(now_is));
  else
    perform app.note_task_change(me, was, was_details, now_is);
  end if;
  if now_is.assignee_id is distinct from was.assignee_id then
    perform app.tell_assignee(me, now_is);
  end if;
  return now_is.code;
end $$;

create function public.task_move(task_id uuid, to_status text) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform public.task_save(task_move.task_id, jsonb_build_object('status', to_status), false);
end $$;

create function public.task_archive(task_id uuid, archived boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  task constant public.tasks := app.task_to_change(me, task_archive.task_id, true);
begin
  if (task.archived_at is not null) = archived then
    return;
  end if;
  update public.tasks t set archived_at = case when archived then now() end where t.id = task.id;
  perform app.write_history(me, task, 'archived', (not archived)::text, archived::text);
  perform app.write_audit(me.entity_id, me.id, case when archived then 'Task archived' else 'Task brought back' end,
    'task', task.id, null, null, app.task_name(task));
end $$;

create function public.task_watch(task_id uuid, watching boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  task public.tasks;
begin
  select t.* into task from public.tasks t where t.id in (select app.task_ids_seen_by(me.id, task_watch.task_id));
  if task.id is null then
    raise exception 'not_found';
  end if;
  if watching then
    insert into public.task_watchers (entity_id, task_id, person_id) values (me.entity_id, task.id, me.id)
      on conflict do nothing;
  else
    delete from public.task_watchers w
      where w.entity_id = me.entity_id and w.task_id = task.id and w.person_id = me.id;
  end if;
  if found then
    perform app.write_audit(me.entity_id, me.id, case when watching then 'Task watched' else 'Task no longer watched' end,
      'task', task.id, null, null, app.task_name(task));
  end if;
end $$;

------------------------------------------------------------------------------------------------------------- comments

-- Whom a comment tells. After each "@" the longest name that fits says who is meant, among everyone in the company. Of
-- people with the same name it is the one who was picked; if nobody was, it is nobody. People who can't see the task are
-- never told.
create function app.mentions_in(task public.tasks, words text, picked uuid[]) returns jsonb
language sql stable set search_path = '' as $$
  with parts as (
    select part, place, lag(part) over (order by place) as before
    from regexp_split_to_table(words, '@') with ordinality one (part, place)
  ),
  names as (
    select u.id, app.full_name(u) as name, one.said
    from public.users u
    cross join lateral (
      select distinct on (lower(said)) said from unnest(array[app.full_name(u), u.first_name, u.preferred_name]) said
      where trim(said) <> '') one
    where words ~ '@' and u.entity_id = task.entity_id and u.status = 'active'
  ),
  -- An "@" in the middle of an email address names nobody.
  fits as (
    select p.place, n.id, n.name, n.said, n.id = any (picked) as was_picked,
      rank() over (partition by p.place order by char_length(n.said) desc) as turn
    from (select * from parts where place > 1 and before !~ '[[:alnum:]._-]$' order by place limit 50) p
    join names n on lower(left(p.part, char_length(n.said))) = lower(n.said)
      and substr(p.part, char_length(n.said) + 1, 1) !~ '[[:alnum:]]'
  ),
  meant as (
    select f.*, count(*) over (partition by f.place) as could_be, bool_or(f.was_picked) over (partition by f.place) as any_picked
    from fits f where f.turn = 1
  ),
  told as (
    select distinct on (m.id) m.id, m.name, m.said from meant m
    where (m.was_picked or (m.could_be = 1 and not m.any_picked)) and m.id in (select app.viewers_of(task))
    order by m.id, char_length(m.said) desc
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'said', said)
    order by array_position(picked, id), name), '[]')
  from told;
$$;

-- Answers how many people it told. A comment that is sent again keeps the later words, and tells only those they add.
create function public.comment_add(comment_id uuid, task_id uuid, words text, mentioned uuid[]) returns int
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  -- The task is held, so a comment that is sent twice waits for the first one here.
  task constant public.tasks := app.task_to_change(me, comment_add.task_id, false);
  said constant text := app.typed('words', words, 1, 5000);
  was public.task_comments;
  people jsonb;
  person uuid;
begin
  select c.* into was from public.task_comments c where c.id = comment_id;
  if was.id is not null and (was.task_id, was.author_id) is distinct from (task.id, me.id) then
    raise exception 'not_found';
  end if;
  if was.words = said then
    people := was.mentions;
  else
    people := app.mentions_in(task, said, coalesce(mentioned, '{}'));
    insert into public.task_comments (id, entity_id, task_id, author_id, words, mentions)
      values (comment_id, me.entity_id, task.id, me.id, said, people)
      on conflict (id) do update set words = excluded.words, mentions = excluded.mentions;
    for person in
      select (one ->> 'id')::uuid from jsonb_array_elements(people) one
      where one ->> 'id' <> me.id::text and not coalesce(was.mentions @> jsonb_build_array(jsonb_build_object('id', one ->> 'id')), false)
    loop
      perform app.notify(person, 'mentioned',
        jsonb_build_object('code', task.code, 'by', app.full_name(me), 'words', left(said, 200)), '/task-' || task.code);
    end loop;
    perform app.write_audit(me.entity_id, me.id, case when was.id is null then 'Comment added' else 'Comment changed' end,
      'task', task.id, null, null, app.task_name(task));
  end if;
  return (select count(*) from jsonb_array_elements(people) one where one ->> 'id' <> me.id::text);
end $$;

--------------------------------------------------------------------------------------------------------------- files

-- The place for a file that is about to be sent. The browser sends it straight to the file store.
create function public.file_start(file_id uuid, task_id uuid, called text, bytes bigint, kind text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  task constant public.tasks := app.task_to_change(me, file_start.task_id, false);
  file public.task_files;
begin
  perform app.need(coalesce(trim(called), '') <> '' and file_start.bytes > 0 and file_id is not null, 'file');
  if file_start.bytes > 26214400 then
    raise exception 'too_large';
  end if;
  select f.* into file from public.task_files f where f.id = file_id;
  if file.id is null then
    if (select count(*) from public.task_files f where f.entity_id = me.entity_id and f.task_id = task.id) >= 200 then
      raise exception 'limit_reached';
    end if;
    insert into public.task_files (id, entity_id, task_id, added_by, name, kind, bytes, path)
      values (file_id, me.entity_id, task.id, me.id, right(trim(called), 200),
        coalesce(nullif(left(trim(file_start.kind), 120), ''), 'application/octet-stream'), file_start.bytes,
        me.entity_id || '/tasks/' || to_char(now(), 'YYYY-MM') || '/' || gen_random_uuid())
      returning * into file;
  elsif (file.task_id, file.added_by, file.bytes) is distinct from (task.id, me.id, file_start.bytes) then
    raise exception 'not_found';
  end if;
  return file.path;
end $$;

create function public.file_arrived(file_id uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  file public.task_files;
  task public.tasks;
begin
  select f.* into file from public.task_files f where f.id = file_id and f.added_by = me.id for update;
  if file.id is null then
    raise exception 'not_found';
  end if;
  if file.ready_at is not null then
    return;
  end if;
  task := app.task_to_change(me, file.task_id, false);
  update public.task_files f set ready_at = now() where f.id = file.id;
  perform app.write_history(me, task, 'file', null, file.name);
  perform app.write_audit(me.entity_id, me.id, 'File attached', 'task', task.id, null, jsonb_build_object('file', file.name),
    app.task_name(task));
end $$;

-- Where a file is, for someone who sees its task. Empty for everyone else.
create function public.file_open(file_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
begin
  return (
    select jsonb_build_object('path', f.path, 'name', f.name) from public.task_files f
    where f.id = file_id and f.entity_id = me.entity_id and f.ready_at is not null
      and exists (select from app.task_ids_seen_by(me.id, f.task_id)));
end $$;

----------------------------------------------------------------------------------------------------------- the pages

create function app.my_day(me public.users) returns date
language sql stable set search_path = '' as $$
  select (now() at time zone app.zone_of(me.id, null))::date;
$$;

-- Orders P2 before P10, and sub-projects right after their parent.
create function app.code_order(code text) returns text
language sql immutable set search_path = '' as $$
  select lpad(code, 10, ' ');
$$;

create function public.projects_page(page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  seen constant uuid[] := array(
    select p.id from public.projects p where p.archived_at is null and p.id in (select app.project_ids_seen_by(me.id)));
  tasks_seen constant uuid[] := array(select app.task_ids_seen_by(me.id));
  knows_clients constant boolean := app.knows_clients(me);
begin
  return jsonb_build_object('found', cardinality(seen), 'may_create', app.role_may(app.role_of(me.id), 'work.manage'),
    'shows_clients', knows_clients,
    'projects', (
      with recursive tree (id, path) as (
        select p.id, array[app.code_order(p.code)] from public.projects p
        where p.id = any (seen) and (p.parent_id is null or p.parent_id <> all (seen))
        union all
        select p.id, t.path || app.code_order(p.code)
        from tree t join public.projects p on p.entity_id = me.entity_id and p.parent_id = t.id where p.id = any (seen)
      ),
      shown as (
        select * from tree order by path collate "C" limit 50 offset 50 * (greatest(page, 1) - 1)
      )
      select coalesce(jsonb_agg(jsonb_build_object('code', p.code, 'name', p.name,
        'parent', (select up.code from public.projects up where up.id = p.parent_id and up.id = any (seen)),
        'client', case when knows_clients then c.name end, 'owner', app.full_name(o), 'team', t.name,
        'boards', (select count(*) from public.boards b where b.entity_id = me.entity_id and b.project_id = p.id),
        'tasks', (select count(*) from public.tasks k where k.entity_id = me.entity_id and k.project_id = p.id
          and k.archived_at is null and k.id = any (tasks_seen)),
        'is_billable', p.is_billable, 'status', p.status, 'due_on', p.due_on) order by s.path collate "C"), '[]')
      from shown s
      join public.projects p on p.id = s.id
      join public.users o on o.id = p.owner_id
      left join public.clients c on c.id = p.client_id
      left join public.teams t on t.id = p.team_id));
end $$;

create function public.project_page(called text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  seen constant uuid[] := array(select app.project_ids_seen_by(me.id));
  tasks_seen uuid[];
  project public.projects;
begin
  select p.* into project from public.projects p
    where p.entity_id = me.entity_id and p.code = upper(called) and p.id = any (seen);
  if project.id is null then
    return null;
  end if;
  tasks_seen := array(select app.task_ids_seen_by(me.id));
  return jsonb_build_object('id', project.id, 'code', project.code, 'name', project.name, 'status', project.status,
    'start_on', project.start_on, 'due_on', project.due_on, 'is_billable', project.is_billable,
    'is_archived', project.archived_at is not null,
    'client', (select jsonb_build_object('id', c.id, 'name', c.name) from public.clients c
      where c.id = project.client_id and app.knows_clients(me)),
    'team', (select jsonb_build_object('id', t.id, 'name', t.name) from public.teams t where t.id = project.team_id),
    'owner', (select jsonb_build_object('id', u.id, 'name', app.full_name(u)) from public.users u where u.id = project.owner_id),
    'parent', (select jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name) from public.projects p
      where p.id = project.parent_id and p.id = any (seen)),
    'has_hidden_parent', coalesce(project.parent_id <> all (seen), false),
    'children', (select coalesce(jsonb_agg(jsonb_build_object('code', p.code, 'name', p.name) order by app.code_order(p.code)), '[]')
      from public.projects p
      where p.entity_id = me.entity_id and p.parent_id = project.id and p.archived_at is null and p.id = any (seen)),
    'boards', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'tasks', (
        select count(*) from public.tasks k where k.entity_id = me.entity_id and k.project_id = project.id
          and k.board_id = b.id and k.archived_at is null and k.id = any (tasks_seen))) order by b.place), '[]')
      from public.boards b where b.entity_id = me.entity_id and b.project_id = project.id),
    'may_edit', app.runs_project(me, project.id), 'may_add', not app.is_view_only(me) and project.archived_at is null);
end $$;

-- One line of a list of tasks.
create function app.task_line(task public.tasks) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', task.id, 'code', task.code, 'title', task.title,
    'type', (select t.name from public.task_types t where t.id = task.type_id),
    'assignee', (select app.full_name(u) from public.users u where u.id = task.assignee_id),
    'status', task.status, 'priority', task.priority, 'due_on', task.due_on, 'estimate_min', task.estimate_min,
    'labels', to_jsonb(app.labels_of(task)),
    'comments', (select count(*) from public.task_comments c where c.entity_id = task.entity_id and c.task_id = task.id));
$$;

-- A page of the tasks the caller sees. Archived ones, and those of archived projects, are left out.
create function public.tasks_page(show text default 'all', in_project uuid default null, on_board uuid default null,
  page int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  today constant date := app.my_day(me);
  seen constant uuid[] := array(select app.task_ids_seen_by(me.id));
  chosen uuid[];
begin
  perform app.need(show in ('all', 'mine', 'week', 'overdue'), 'show');
  chosen := array(
    select t.id from public.tasks t left join public.projects p on p.id = t.project_id
    where t.entity_id = me.entity_id and t.id = any (seen) and t.archived_at is null
      and (in_project is null or t.project_id = in_project) and (in_project is not null or p.archived_at is null)
      and (on_board is null or t.board_id = on_board)
      and case show when 'mine' then t.assignee_id = me.id
        when 'week' then t.status <> 'done' and t.due_on between today and today + 6
        when 'overdue' then t.status <> 'done' and t.due_on < today
        else true end
    order by p.id is null, app.code_order(p.code) collate "C", t.sequence);
  return jsonb_build_object('found', cardinality(chosen), 'today', today, 'tasks', (
    select coalesce(jsonb_agg(app.task_line(t) || jsonb_build_object(
      'subtasks', (select count(*) from public.tasks s where s.entity_id = me.entity_id and s.parent_id = t.id
        and s.archived_at is null and s.id = any (seen)),
      'subtasks_done', (select count(*) from public.tasks s where s.entity_id = me.entity_id and s.parent_id = t.id
        and s.archived_at is null and s.status = 'done' and s.id = any (seen))) order by one.place), '[]')
    from unnest(chosen[50 * (greatest(page, 1) - 1) + 1 : 50 * greatest(page, 1)]) with ordinality one (id, place)
    join public.tasks t on t.id = one.id));
end $$;

create function public.task_page(called text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  task public.tasks;
  may_edit boolean;
begin
  select t.* into task from public.tasks t where t.entity_id = me.entity_id and t.code = upper(called);
  if task.id is null or not exists (select from app.task_ids_seen_by(me.id, task.id)) then
    return null;
  end if;
  may_edit := app.edits_task(me, task);
  return app.task_line(task) || jsonb_build_object('description', task.description, 'start_on', task.start_on,
    'today', app.my_day(me), 'is_billable', task.is_billable, 'is_archived', task.archived_at is not null,
    'type_id', task.type_id,
    'project', (select jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name) from public.projects p
      where p.id = task.project_id),
    'board', (select jsonb_build_object('id', b.id, 'name', b.name) from public.boards b where b.id = task.board_id),
    'parent', (select jsonb_build_object('id', t.id, 'code', t.code, 'title', t.title) from public.tasks t
      where t.id = task.parent_id and exists (select from app.task_ids_seen_by(me.id, t.id))),
    'has_hidden_parent', task.parent_id is not null and not exists (select from app.task_ids_seen_by(me.id, task.parent_id)),
    'assignee', (select jsonb_build_object('id', u.id, 'name', app.full_name(u), 'title', u.title)
      from public.users u where u.id = task.assignee_id),
    'watchers', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', app.full_name(u)) order by w.created_at, u.id), '[]')
      from public.task_watchers w join public.users u on u.id = w.person_id
      where w.entity_id = me.entity_id and w.task_id = task.id
        and exists (select from app.task_ids_seen_by(w.person_id, task.id))),
    'subtasks', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'code', t.code, 'title', t.title,
        'status', t.status, 'may_edit', app.edits_task(me, t)) order by t.sequence), '[]')
      from public.tasks t
      where t.entity_id = me.entity_id and t.parent_id = task.id and t.archived_at is null
        and exists (select from app.task_ids_seen_by(me.id, t.id))),
    'comments', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'by', app.full_name(u), 'at', c.created_at,
        'words', c.words, 'mentions', c.mentions) order by c.created_at), '[]')
      from public.task_comments c join public.users u on u.id = c.author_id
      where c.entity_id = me.entity_id and c.task_id = task.id),
    'files', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'bytes', f.bytes,
        'by', app.full_name(u), 'at', f.ready_at) order by f.created_at), '[]')
      from public.task_files f join public.users u on u.id = f.added_by
      where f.entity_id = me.entity_id and f.task_id = task.id and f.ready_at is not null),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('at', h.created_at, 'by', h.actor_name, 'field', h.field,
        'was', h.was, 'now_is', h.now_is) order by h.created_at desc), '[]')
      from (
        select * from public.task_history one where one.entity_id = me.entity_id and one.task_id = task.id
        order by one.created_at desc limit 200) h),
    'may_edit', may_edit, 'may_comment', not app.is_view_only(me), 'i_watch', exists (
      select from public.task_watchers w
      where w.entity_id = me.entity_id and w.task_id = task.id and w.person_id = me.id),
    -- Only a person who can write a comment needs to know whom it could tell.
    'can_be_mentioned', case when app.is_view_only(me) then '[]' else (
      select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', app.full_name(u),
        'first', coalesce(u.preferred_name, u.first_name), 'title', u.title) order by app.full_name(u)), '[]')
      from public.users u where u.id <> me.id and u.id in (select app.viewers_of(task))) end,
    -- What "Set parent" offers.
    'can_be_parent', case when not may_edit or exists (
        select from public.tasks t where t.entity_id = me.entity_id and t.parent_id = task.id) then '[]' else (
      select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'code', t.code, 'title', t.title) order by t.sequence), '[]')
      from (
        select k.* from public.tasks k
        where k.entity_id = me.entity_id and k.project_id is not distinct from task.project_id and k.id <> task.id
          and k.parent_id is null and k.archived_at is null and k.id in (select app.task_ids_seen_by(me.id))
        order by k.sequence desc limit 500) t) end);
end $$;

-- What the pop-ups for a new or changed project or task offer this person.
create function public.work_choices() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.need_work();
  manages constant boolean := app.role_may(app.role_of(me.id), 'work.manage');
  people constant uuid[] := app.my_person_ids();
  teams constant uuid[] := app.my_team_ids();
begin
  return jsonb_build_object('me', me.id, 'may_create_projects', manages,
    'may_add', not app.is_view_only(me), 'today', app.my_day(me),
    'projects', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name, 'boards', (
        select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) order by b.place)
        from public.boards b where b.entity_id = me.entity_id and b.project_id = p.id)) order by app.code_order(p.code)), '[]')
      from public.projects p where p.archived_at is null and p.id in (select app.project_ids_seen_by(me.id))),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', app.full_name(u)) order by app.full_name(u)), '[]')
      from public.users u join public.roles r on r.id = u.role_id
      where u.entity_id = me.entity_id and u.id = any (people) and r.base <> 'view_only'
        and (app.work_person(u.id)).id is not null),
    'types', (select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by t.place)
      from public.task_types t where t.entity_id = me.entity_id),
    'clients', case when manages then (
      select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.code), '[]')
      from public.clients c where c.entity_id = me.entity_id and c.archived_at is null) else '[]' end,
    'teams', case when manages then (
      select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by lower(t.name)), '[]')
      from public.teams t where t.entity_id = me.entity_id and t.id = any (teams)) else '[]' end,
    'owners', case when manages then (
      select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', app.full_name(u)) order by app.full_name(u)), '[]')
      from app.leaders(me.entity_id) one join public.users u on u.id = one.person_id
      where u.id = any (people) and (app.work_person(u.id)).id is not null) else '[]' end,
    'next_code', case when manages then 'P' || app.padded(app.free_project_number(me.entity_id, coalesce(
      (select c.last from app.counters c where c.entity_id = me.entity_id and c.kind = 'project'), 0)), 3) end);
end $$;

-- What the Work menu shows. The website groups the projects by their status, 50 of each.
-- For every page, so someone without a Work login gets nothing instead of a refusal.
create function public.work_menu() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me constant public.users := app.work_person(app.my_user_id());
begin
  if me.id is null then
    return null;
  end if;
  return (
    with seen as (
      select p.code, p.name, p.status, row_number() over (partition by p.status order by app.code_order(p.code)) as turn
      from public.projects p where p.archived_at is null and p.id in (select app.project_ids_seen_by(me.id))
    )
    select jsonb_build_object('projects', count(*),
      'totals', jsonb_build_object('active', count(*) filter (where s.status = 'active'),
        'on_hold', count(*) filter (where s.status = 'on_hold'),
        'completed', count(*) filter (where s.status = 'completed')),
      'my_open_tasks', (select count(*) from public.tasks t left join public.projects p on p.id = t.project_id
        where t.entity_id = me.entity_id and t.assignee_id = me.id and t.status <> 'done' and t.archived_at is null
          and p.archived_at is null),
      'listed', coalesce(jsonb_agg(jsonb_build_object('code', s.code, 'name', s.name, 'status', s.status)
        order by app.code_order(s.code)) filter (where s.turn <= 50), '[]'))
    from seen s);
end $$;

-------------------------------------------------------------------------------------------------------- who may run what

grant execute on function
  app.my_task_ids(), app.my_project_ids(), public.bell(), public.bell_seen(timestamptz), public.project_save(uuid, jsonb, boolean),
  public.project_archive(uuid, boolean), public.task_save(uuid, jsonb, boolean), public.task_move(uuid, text),
  public.task_archive(uuid, boolean), public.task_watch(uuid, boolean), public.comment_add(uuid, uuid, text, uuid[]),
  public.file_start(uuid, uuid, text, bigint, text), public.file_arrived(uuid), public.file_open(uuid),
  public.projects_page(int), public.project_page(text), public.tasks_page(text, uuid, uuid, int), public.task_page(text),
  public.work_choices(), public.work_menu()
  to authenticated;
